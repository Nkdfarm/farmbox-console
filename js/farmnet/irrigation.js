// FarmNet Irrigation (owner, 20 Nov 2026: "a more intuitive irrigation page with visual tanks and with possibility
// to edit recipes for farm managers and admin, clear recipes with visual as well"). For each fertigation centre:
//   Water      the water's way through the centre as it is piped (owner, 19 Dec 2026), left to right: borehole → filtered →
//              RO and rain → the mixer → the irrigation valve (top) and the day tank (bottom), which feeds it; on the right the
//              loop (20 Dec 2026): day tank ⇄ disinfector → chiller (Route B) → sump; over them the plants' drain water to the
//              sump, under them the sump's way back to the day tank. An arrow flashes while water runs
//   Programs   the day on show, today unless another is chosen at the right of the line (irrigation-day.js, 19 Dec 2026):
//              each program on a 24-hour clock: the whole day its last saved settings make and, over it, the real shots;
//              a press on a program's row opens it in full (programs.js), where the Admin and Farm manager change
//              its on/off, start times or cycling windows, valve run times and recipe (the time pressed is offered
//              for a new start)
//              in the order of the bays, each with its number, an empty bay with ＋ Add (bays.js, 24 Dec 2026)
//              a tank's filling has a line there too, under the programs (mixing.js fillRow, 20 Dec 2026); the drawn tank opens the same
//              window: its recipe, its two levels, its on/off. An icon before each name says what starts it (kindIcon).
//              The disinfector's line is the last (cleaning.js cleanRow): its times, its runs, its window
//   Recipes    one card each, EC and pH on a scale, its channels; a press opens it in full (recipes.js), where
//              the Admin and Farm manager change its EC, pH and channel ratios
//              In use (by an irrigation program, a mixing program, or in a mixer now) and Library; a recipe card
//              may be dragged onto a program's row to make it mix that recipe (irrigation-actions.js assignRecipe)
//              A ✕ on a program's row and on a recipe card (shown under the pointer; always on a touch screen)
//              deletes it — with the same blocks as Delete… in its drawer (owner, 20 Nov 2026)
//   Runs       the run records (today / 2 days / 7 days), folded
//   Deleted    the programs and recipes deleted here, kept by the function (0283), to make again, folded
//   Valves and bays   which zones and positions each valve waters, folded (0288, valves.js); EC and pH per crop, once for
//              the page, folded (0288)
// Each program's row has its On / Off switch and ▶ Water now (owner, 15 Dec 2026; irrigation-actions.js). Since 29 Dec 2026 (owner)
// the card has no title and no row of buttons: Stop the run and Refill mode are two icons on the mixer's box, the valve's box has none.
// A tank that refills by itself has a settings icon: the levels it starts and stops at (tankrefill.js).
import { el, drawer, field, icon, pref, toast, fmtNum, farmLocal } from '../ui.js';
import { openRecipe, newRecipe, recipeCard, gauge, chanLabel, EC_SCALE, PH_SCALE, TEMP_SCALE } from './recipes.js';
import { openProgram, newProgram, treeOf } from './programs.js';
import { openSunCycle, newSunCycle } from './suncycle.js';
import { isSunCycle, srsOf, diyOf, sunOf, programOn, planFromFarmnet, nextShot, pausesOf } from './windows-plan.js';
import { quickDelete, assignRecipe, deletedList, programControls } from './irrigation-actions.js';
import { mixingRows, openMixing, tankChoices, tankOf, fillRow, fillTank, dropBar, clearBar } from './mixing.js';
import { cleanRow, openCleaning } from './cleaning.js';
import { valvesSection, rangesSection, confirmBays } from './valves.js';
import { placesOf, toConfirm } from './bays.js';
import { mixerIcon, openMixer } from './mixer-panel.js';
import { gearIcon, openTankRefill } from './tankrefill.js';
import { refillIcon, refillLog, refillPanel } from './refill.js';
import { stop } from './commands.js';
import { refillsOf } from './refill-state.js';
import { sensorExplorer } from './explorer.js';
import { logCard, alarmsChip } from './sensors.js';
import { tagCmd } from '../registry.js';
import { dayClock, dayName, dayNav, programsNow, readDay } from './irrigation-day.js';
import { DAYS_BEFORE, WATER_NAME, airPumpId, airPumpNow, chillerNow, cleanSources, fillsOn, fromDayTank, handStartsToday, joinSignals, logOf, mixerTempIds, mixingLater, mixingNow, openValve, pumpNow, readGaps, recipeWord, refused, renamedPrograms, routeIds, signalHalves, sumpId, sumpLevel, switchedOnToday, changedToday, valveNames, tankProbe, tankProbeIds, tod, underNewNames, unlisted, valveIdsOf, valvesToRead, waterFlows, waterOrder, waterTemp, withSignals } from './irrigation-records.js';
import { drainStrip } from '../bay-link.js';
import { recipeColour } from '../planner/types.js';
import { DAY_SPANS, NO_SENSOR, ask, askNow, bad, card, centres, isKept, isReplay, keptAtOf, link, nowLocal, num, page, range, short, show, soft, sourcesOf, spanPicker, table, valveZones } from './shell.js';

// FarmNet's device types (status/detail "type")
const T = { RAW: 4, DAY: 5, DISINFECTED: 6, NOT_DISINFECTED: 7, ACID: 8 };
const val = (list, n) => (list || []).find(d => d.N === n);
const valT = (list, t) => (list || []).find(d => Number(d.T) === t);
// FarmNet's programs speak its own words; in English they are already English, in Chinese they are translated here
const WORDS = { '每天执行': 'Daily', '定时': 'Timer', '循环': 'Cycle', '辐射累积': 'Light sum', '自定义': 'Custom', '基质重量': 'Substrate weight',
  'AI灌溉': 'AI', '排队等待': 'Queued', '等待重试': 'Waiting to retry', '运行中': 'Running', '等待运行': 'Waiting', 'Execute Daily': 'Daily', None: '—' };
const say = s => { const t = String(s ?? '').trim(); return WORDS[t] ?? t.replace(/^间隔(\d+)天执行$/, 'Every $1 days').replace(/^Interval (\d+) Days?$/i, 'Every $1 days'); };

// days: the day on show of each centre (a past day, or today) and the past days already read — for as long as the page is
// open: opened again, it is on today (owner, 19 Dec 2026)
// the opening of the page whose address asked for the alarms line (farmnet/irrigation/alarms) or the first mixer's panel (…/mixing) open
const alarmsOpened = new WeakSet(), mixingOpened = new WeakSet();
// The page FarmNet's beat draws again every 5 s, and under it the Sensors graph (explorer.js), which is never drawn again
export function renderFnIrrigation(mount, farm, app, quiet) {
  let host = mount.querySelector(':scope > .fn-live');
  if (!host || mount._fnFarm !== farm.id) {
    host = el('div', 'fn-live'); mount._fnFarm = farm.id;
    const asked = String(app?.arg || '').split('/')[0] === 'sensors';
    if (asked) history.replaceState(history.state, '', location.hash.replace(/\/sensors(?=\/|$)/, ''));
    mount.replaceChildren(host, sensorExplorer(farm, asked));
  }
  return drawIrrigation(host, farm, app, quiet);
}
async function drawIrrigation(mount, farm, _app, quiet, days = new Map()) {
  const go = () => drawIrrigation(mount, farm, null, true, days);
  await page(mount, farm, null, async (ctx, body) => {
    const { at, seg } = spanPicker('fbc_fn_irr_span', DAY_SPANS, go);
    // each bay's last drain reading, a link to the bay; nothing without one (28 Dec 2026). In the tool bar since 29 Dec 2026, on
    // the line of the tabs, FarmNet's age and the units (tb-lift: app.js collectActions)
    const chips = drainStrip(farm);
    chips.classList.add('tb-lift');
    // FarmNet's alarms, a button beside its age, the list above the water path when pressed (29 Dec 2026: the Alarms tab went); the address farmnet/irrigation/alarms opens it
    // once: the beats every 5 s draw with the same _app, and the address loses its /alarms, so a fold sticks and a reload keeps it
    const openAlarms = !!_app && String(_app.arg || '').split('/')[0] === 'alarms' && !alarmsOpened.has(_app);
    if (openAlarms) { alarmsOpened.add(_app); history.replaceState(history.state, '', location.hash.replace(/\/alarms(?=\/|$)/, '')); }
    const alarm = alarmsChip(farm, go, openAlarms);
    body.append(chips, alarm.chip);
    const [cl, cmds, zones, alarms] = await Promise.all([centres(farm), soft(refillLog(farm)), soft(valveZones(farm)), alarm.panel]);
    if (alarms) body.append(alarms);
    const log = { ...cmds, v: (cmds.v || []).slice(0, 10) };
    const refills = ctx.refills = ctx.programs.refills = refillsOf(cmds.v);      // refill mode (19 Dec 2026): the mixers paused to refill the tanks
    if (!cl.length) { body.append(el('div', 'note', 'FarmNet lists no fertigation centre.')); return; }
    // what the centre's status does not say, read from its signal sources: the mixer's water temperature, the day tank's oxygen, the chiller's routes, the sump
    // (of a farm with one disinfector: with two, whose routes they are would be a guess)
    const extra = soft((async () => {
      const src = await sourcesOf(farm);
      const temps = mixerTempIds(src, cl.flatMap(c => c.status.v?.fertList || []));
      const routes = cl.flatMap(c => c.status.v?.disiList || []).length === 1 ? routeIds(src) : null;
      const sump = routes ? sumpId(src) : null;
      // a question each: a route FarmNet does not answer for must not take the mixer's temperature with it
      const real = ids => (ids.length ? ask(farm, 'source_real', { srcId: ids.join(',') }) : []);
      // the day tank's level, minute by minute: the sump's pump is seen in it (pumpNow)
      const dayTanks = cl.flatMap(c => (c.status.v?.tankList || []).filter(t => t.type === T.DAY).map(t => `1/${c.id}/${T.DAY}/${t.id}/`));
      const level = routes && dayTanks.length === 1 ? src.find(x => x.id.startsWith(dayTanks[0]) && /level/i.test(x.label) && /^cm$/i.test(x.unit))?.id : null;
      const probe = dayTanks.length === 1 ? tankProbeIds(src, farm.code) : null;
      // the day tank's air pump, on or off (owner, 21 Dec 2026)
      const pump = dayTanks.length === 1 ? airPumpId(src) : null;
      const past = level ? ask(farm, 'source_history', { srcId: level, startTime: nowLocal(10).slice(0, 16), endTime: nowLocal().slice(0, 16) }, true) : null;
      const [temp, way, deep, rise, air, blow] = await Promise.all([soft(real(temps)), soft(real(routes ? [routes.A, routes.B] : [])), soft(real(sump ? [sump] : [])), soft(Promise.resolve(past)), soft(real(probe ? [probe.o2, probe.temp].filter(Boolean) : [])), soft(real(pump ? [pump] : []))]);
      return { temp: temp.v ? waterTemp(temps, temp.v) : null, chiller: routes ? chillerNow(routes, way.v || []) : null, routes, kept: keptAtOf(way.v) !== null, level: rise.v && keptAtOf(rise.v) === null ? rise.v.dataList : null, sump: sumpLevel(sump, deep.v), probe: probe ? tankProbe(probe, air.v) : null, airPump: pump ? { on: airPumpNow(pump, blow.v) } : null };
    })());
    const per = await Promise.all(cl.map(async c => {
      const [programs, manual, formulas, records, tree] = await Promise.all([

        soft(ask(farm, 'irrigation_programs', { id: c.id })),
        soft(ask(farm, 'irrigation_manual', { id: c.id })),
        soft(ask(farm, 'formulas', { id: c.id })),
        soft(ask(farm, 'irrigation_records', { id: c.id, type: 0, ...range(DAYS_BEFORE) })),   // a run is filed under the day it started; the Runs list takes its span of them
        soft(ask(farm, 'valve_groups', { id: c.id, group: 1 }).then(treeOf)),
      ]);
      const params = await Promise.all((programs.v || []).map(p => soft(ask(farm, 'program_param', { id: c.id, proId: p.ID }))));
      // each mixer's own programs: a recipe a mixing program uses is "in use" too
      const mixProgs = await Promise.all((c.status.v?.fertList || []).map(f => soft(ask(farm, 'fert_programs', { id: c.id, devId: f.id }))));
      const mixers = (c.status.v?.fertList || []).map(f => f.id);
      const mixPars = await Promise.all(mixProgs.flatMap((m, j) => (Array.isArray(m.v) ? m.v : []).map(p => ({ p, dev: mixers[j] })))
        .map(async x => ({ ...x, par: (await soft(ask(farm, 'mix_param', { id: c.id, proId: x.p.ID }))).v || null })));
      // the fillings of the last 7 days: today's on the clock, and when the last one was
      const fillRecs = Object.fromEntries(await Promise.all(mixers.map(async d => [d, await soft(ask(farm, 'fert_records', { id: c.id, devId: d, ...range(6) }))])));
      // the disinfectors: their programs in full, and what they ran today (a run of last night that ended today too)
      const cleaners = await Promise.all((c.status.v?.disiList || []).map(async d => {
        const [list, recs] = await Promise.all([soft(ask(farm, 'disi_programs', { id: c.id, devId: d.id })), soft(ask(farm, 'disi_records', { id: c.id, devId: d.id, ...range(1) }))]);
        const progs = (Array.isArray(list.v) ? list.v : []).filter(p => num(p?.ID) !== null);
        return { id: d.id, recs, progs: await Promise.all(progs.map(async p => ({ p, par: (await soft(ask(farm, 'disi_param', { id: c.id, proId: p.ID }))).v || null }))) };
      }));
      // a sun-cycle program's window is the whole day: its irrigations come from its interval and on/off per period (DIY),
      // so the clock reads those too and draws the day the sun-cycle panel shows (owner, 26 Nov 2026: Tomato 1's row was
      // one full-day band, not its morning cycles)
      const suns = await Promise.all((programs.v || []).map((p, j) => {
        const par = params[j]?.v;
        if (!isSunCycle(par)) return null;
        const sr = srsOf(par);
        const get = s => soft(ask(farm, 'diy_get', { id: c.id, type: 0, proId: p.ID, SR: s }).then(diyOf));
        return Promise.all([get(sr.cst), get(sr.en)]).then(([cst, en]) => ({ cst: cst.v, en: en.v, e: cst.e || en.e }));
      }));
      // a program in cycle mode keeps one run record open while it is on, so its shots are read from its valves' records
      // (type 1, one row a valve opening; owner, 16 Dec 2026: "why we do not see the shoot realized on naked heart as for
      // fix time cycles")
      // and those of every program that is on, for what another one gave through its valves (24 Dec 2026)
      const day = nowLocal().slice(0, 10);
      const valves = valvesToRead(programs.v || [], params.map(x => x.v || null), records.v?.record || [], day, (programs.v || []).map((_, j) => programOn(params[j]?.v || null, suns[j])));
      // one valve after another: asked together, FarmNet once answered Bay 5's question with NFT Group's list (16 Dec 2026)
      const valveRecs = {};
      for (const d of valves) valveRecs[d] = await soft(ask(farm, 'irrigation_records', { id: c.id, type: 1, devId: d, ...range(0) }));
      // and each of those valves' "Switch Status" signal, minute by minute since midnight: a history FarmNet keeps itself,
      // which shows a shot while the valve log does not list it yet (owner, 16 Dec 2026: "no blue dot on EBB New of this
      // morning" — its 06:34–06:44 shot was in the signal, not in the log). Not filled for every valve (Bay 5 and NFT
      // Group stayed 0 on 16 Dec): a valve whose signal is 0 simply adds nothing.
      // The disinfectors' lamp and flow in the same question, for a run FarmNet lost (26 Dec 2026)
      const heard = [...valves.map(d => `1/${c.id}/0/${d}/2`), ...cleaners.flatMap(d => cleanSources(c.id, d.id))];
      const halves = signalHalves(day, tod(nowLocal())).map(h => ({ srcId: heard.join(','), ...h }));
      const signals = heard.length ? await soft((async () => {
        const out = [];
        // one after the other, as the valves' logs. The afternoon not given, or not kept yet in the copy a page opens on: the morning alone
        for (const h of halves) {
          if (!out.length) out.push(await ask(farm, 'source_history', h));
          else if (!isReplay() || isKept(farm, 'source_history', h)) await ask(farm, 'source_history', h).then(v => out.push(v), () => {});
        }
        return joinSignals(out);
      })()) : { v: null };
      return { programs, manual, formulas, records, params, mixProgs, mixPars, mixers, fillRecs, cleaners, suns, valveRecs, signals, tree };
    }));
    const live = (await extra).v || { temp: null, chiller: null, routes: null, level: null, sump: null, probe: null, airPump: null };
    if (!ctx.live()) return;

    // the page opens before its lists (shell.js liveFirst): what every program needs is waited for first
    // (px.may), a program's row once it has itself been read too (ready), the tanks, cleaning and recipes once all that is here
    // (ctx.may); what ran keeps nothing locked
    // once the page is drawn from FarmNet, not from a kept copy: the panel's buttons are the person's then
    if (!!_app && String(_app.arg || '').split('/')[0] === 'mixing' && !ctx.stale && !mixingOpened.has(_app)) {
      const c = cl.find(x => x.status.v?.fertList?.length);
      // a centre FarmNet did not answer for may hold the mixer: the next draw looks again
      if (c || cl.every(x => x.status.v)) { mixingOpened.add(_app); history.replaceState(history.state, '', location.hash.replace(/\/mixing(?=\/|$)/, '')); }
      if (c) openMixer(ctx, c, c.status.v.fertList[0], ctx.programs.may || !!ctx.partly);
    }
    const px = ctx.programs, ready = id => !ctx.waits(`program:${id}`);
    // each line of the clock waits for what it is drawn from: a program for its own reading, a tank's filling (mix-…) and the
    // disinfectors' for theirs
    const gate = box => { if (ctx.waits()) box.querySelectorAll('.ir-row').forEach(row => { row.inert = !(/^\d+$/.test(row.dataset.pid ?? '') && ready(row.dataset.pid)); }); };
    cl.forEach((c, i) => {
      const { programs, manual, formulas, records, params, mixProgs, mixPars, mixers, fillRecs, cleaners, suns, valveRecs, signals, tree } = per[i];
      const s = c.status.v || {};
      const recipes = formulas.v || [];
      // a recipe's colour is its crop's, as on the crop planner; a program's recipe is the one its water source mixes
      const colourOf = name => recipes.some(r => r.NM === name) ? recipeColour(name) : 'var(--text-faint)';
      const recipeOfProgram = id => {
        // the program in full first (its water source's recipe number), else the name FarmNet shows for it
        const par = params[(programs.v || []).findIndex(p => Number(p.ID) === Number(id))]?.v;
        const byId = (Array.isArray(par?.SRC) ? par.SRC : []).map(x => recipes.find(r => Number(r.ID) === Number(x?.FID))?.NM).find(Boolean);
        if (byId) return byId;
        const src = (manual.v || []).find(p => Number(p.ID) === Number(id))?.SRC || [];
        const f = src.map(x => x.FNM).find(n => n && n !== 'None');
        return f || null;
      };
      // its water is the Day Tank's: by the program in full or, when FarmNet did not give it, the list to start by hand
      const fromDay = id => [params[(programs.v || []).findIndex(p => Number(p.ID) === Number(id))]?.v, (manual.v || []).find(p => Number(p.ID) === Number(id))]
        .some(x => fromDayTank(x?.SRC, s.tankList));
      // in a mixer now, and held by one: for later (the day tank's filling, which FarmNet lists all day) or its valves opening
      const mixing = new Set(mixingNow(s).filter(x => x.on).map(x => x.recipe));
      const held = new Set([...(s.fertList || []).flatMap(mixingLater).map(x => x.FA), ...mixingNow(s).map(x => x.recipe)]);
      c.names = { programs: (programs.v || []).map(p => p.NM), recipes: recipes.map(r => r.NM) };   // for Copy…: no two alike
      // who uses a recipe: an irrigation program's water source (its number, from the program in full; else the name
      // FarmNet shows for it), a mixing program (by name: that list carries names)
      const parOf = id => params[(programs.v || []).findIndex(p => Number(p.ID) === Number(id))]?.v || null;
      const usersOf = r => (programs.v || []).filter(p => {
        const par = parOf(p.ID);
        return par && Array.isArray(par.SRC) ? par.SRC.some(x => Number(x?.FID) === Number(r.ID)) : recipeOfProgram(p.ID) === r.NM;
      }).map(p => p.NM);
      const mixUsersOf = r => mixProgs.flatMap(m => (Array.isArray(m.v) ? m.v : []).filter(x => String(x?.FNM ?? '').trim() === String(r.NM).trim()).map(x => `${x.NM} (mixing)`));
      const mixUnknown = mixProgs.some(m => m.e);
      // running: a valve of it open now. A cycle program is on this list all the time it is on, between shots as
      // "Circ. Interval" with no valve (VID -1): that is not running (16 Dec 2026, Water now and the ✕ read this)
      // a program renamed while it runs keeps its old name there and in its run records, until FarmNet starts it again
      const newNames = renamedPrograms(cmds.v, programs.v, c.id);
      const runList = underNewNames(s.valve?.runList, newNames, 'PN'), runRecs = underNewNames(records.v?.record || [], newNames, 'NM');
      const sNow = newNames.size && s.valve ? { ...s, valve: { ...s.valve, runList } } : s;   // for what is drawn of it
      const running = new Set((runList || []).filter(x => Number(x?.VID) !== -1).map(x => String(x?.PN ?? '').trim()));

      // ── the card of the centre ──
      const refillInfo = { refills, pars: mixPars.map(x => x.par).filter(Boolean),
        programs: (programs.v || []).map((p, j) => ({ p, par: params[j]?.v || null, on: programOn(params[j]?.v || null, suns[j]) })) };
      // no title and no row of buttons (owner, 29 Dec 2026): the water path is the first thing. The name stays only where a farm
      // has several centres, to tell their cards apart
      const k = card(cl.length > 1 ? c.name : '');
      if (cl.length === 1) k.querySelector('.fc-head').remove();
      k.setAttribute('role', 'region'); k.setAttribute('aria-label', `${c.name} — irrigation`);
      refills.filter(r => r.centre === Number(c.id)).forEach(r => k.append(refillPanel(ctx, c, r, refillInfo)));
      // no water path is drawn then, so no mixer's box: Stop the run stands beside the error
      const mayStop = px.may || ctx.partly;
      if (c.status.e) { const n = bad(c.status.e); if (mayStop) { n.classList.add('ir-no-status'); n.append(stopIcon(px, c)); } k.append(n); }
      // the tanks a mixing program fills (19 Dec 2026): a press or a dropped recipe changes it
      const fills = [];
      const fresh = keptAtOf(s) === null;
      // the mixer fills the day tank, or did within the minutes pumpNow looks at (a reading up to 4 old, against 3 before it):
      // its level rising is no pump's then
      const today = nowLocal().slice(0, 10), minute = tod(nowLocal());
      const inlet = (s.tankList || []).some(t => t.type === T.DAY && (t.dataList || []).some(x => Number(x.T) === -1 && Number(x.V) === 100));
      const filled = !fresh ? null : inlet || mixingNow(s).some(x => x.fill && x.on)
        || mixPars.some(x => fillsOn(fillRecs[x.dev]?.v?.record, String(x.p.NM ?? '').trim(), today).some(b => b.a <= minute && b.b > minute - 8));
      if (!c.status.e) k.append(waterPath(farm, sNow, colourOf, go, live, (t, node, txt, fullMark) => {
        const item = tankOf(mixPars, t);
        if (!item) return;
        fillTank(ctx, c, node, txt, item, recipes, fullMark);
        fills.push({ item, node, name: t.name, fullMark });
      }, d => openCleaning(ctx, c, d, live.routes),
        // the two icons on the mixer's box (owner, 29 Dec 2026). Stop is the centre's irrigation, so on its first mixer alone, and asks
        // nothing of the lists: never locked while they come (is-urgent, shell.js lockLists). A refill not from a list that was not
        // read: it might hide a program or a refill already open
        // the third (the same day): the mixer's panel, what FarmNet › Mixing was. It reads its own lists
        (f, i) => [ctx.stale ? null : mixerIcon(ctx, c, f, mayStop), mayStop ? i === 0 && stopIcon(px, c) : null, ctx.may && !programs.e && !cmds.e ? refillIcon(ctx, c, f, refillInfo) : null].filter(Boolean),
        // a kept copy says what ran then, not now
        { ...waterFlows(fresh ? sNow : null, live.kept ? null : live.chiller, name => (parOf((programs.v || []).find(p => String(p.NM ?? '').trim() === name)?.ID)?.SRC || []).map(x => x?.SID)),
          pump: pumpNow(live.level, nowLocal(), filled), fresh },
        // the settings icon (owner, 29 Dec 2026): a water-in tank that FarmNet refills, and the tank a mixing program fills (its own window)
        (t, node) => (t.type === T.RAW ? (t.dataList || []).some(x => Number(x.T) === -1) && gearIcon(t.name, () => openTankRefill(ctx, c, t))
          : fills.some(f => f.node === node) && gearIcon(t.name, () => node.click()))));

      // the tanks' fillings, a line each on the clock; of a past day with that day's records
      const markOf = x => fills.find(f => f.item === x)?.fullMark;
      const fillRows = past => mixPars.map(x => decorate => {
        const r = past ? past.data.fillRecs?.[x.dev] : fillRecs[x.dev]?.v?.record;
        return fillRow(ctx, c, x, recipes, { records: r, unread: !r, day: past ? past.day : nowLocal().slice(0, 10), past: !!past, extra: markOf(x) }, decorate);
      });

      // the disinfectors, a line for each of their programs (one that could not be read has its runs all the same)
      const cleanRows = past => (s.disiList || []).flatMap(d => {
        const of = cleaners.find(x => x.id === d.id), progs = of?.progs.length ? of.progs : [{ p: null, par: null }];
        const r = past ? past.data.cleanRecs?.[d.id] : of?.recs.v?.record;
        return progs.map(x => decorate => cleanRow(ctx, c, d, { ...x, all: progs.map(y => String(y.p?.NM ?? '').trim()), first: progs[0].p?.ID },
          { records: r, signals: past ? past.data.signals : signals.v, unread: !r, day: past ? past.day : today, past: !!past, stale: !fresh, open: () => openCleaning(ctx, c, d, live.routes) }, decorate));
      });

      const th = el('div', 'fc-head fc-subhead');
      // the hint takes what room is left, cut with …, so the day switcher adds no line
      const hint = el('span', 'hint ir-head-hint');
      th.append(el('h4', 'fc-sub', 'Programs'), hint);
      // the bays, in the order of the greenhouse
      const links = (zones.v?.links || []).filter(l => Number(l.centre_id) === Number(c.id)), systems = zones.v?.systems || [];
      const places = placesOf({ tree: tree.v, params: params.map(x => x.v), links, systems });
      const addSun = bay => newSunCycle(ctx, c, { recipes, records: runRecs, programs: programs.v || [], after: ctx.redraw, places, bay, others: programsNow(asNow) });
      const addTo = place => { const b = tagCmd(el('button', 'btn btn-sm', '＋ Add'), 'program_add'); b.type = 'button'; b.title = `A new sun-cycle program for bay ${place.word}`; b.onclick = () => addSun(place); return b; };
      if (ctx.may && !programs.e) {
        const nb = tagCmd(el('button', 'btn btn-sm', '＋ Add a program'), 'program_add'); nb.type = 'button';
        nb.onclick = () => newProgram(ctx, c, recipes, programs.v || [], ctx.redraw,
          tankChoices(ctx, c, mixPars, x => openMixing(ctx, c, x.p, recipes, markOf(x))), places);
        // the new format (owner, 21 Nov 2026): a program run by the sun, set in one simple panel
        const ns = tagCmd(el('button', 'btn btn-sm btn-primary', '☀ Add a sun-cycle program'), 'program_add'); ns.type = 'button';
        ns.onclick = () => addSun();
        th.append(ns, nb);
      }
      k.append(th);
      const recipeIn = par => (Array.isArray(par?.SRC) ? par.SRC : []).map(x => recipes.find(r => Number(r.ID) === Number(x?.FID))?.NM).find(Boolean) || null;
      // a press on a program's line; at: the minute pressed on today's clock
      const openIt = (p, at) => (isSunCycle(parOf(p.ID))
        ? openSunCycle(px, c, p, { recipes, records: runRecs, programs: programs.v || [], after: ctx.redraw, places, others: programsNow(asNow) })
        : openProgram(px, c, p, recipes, at, undefined, { records: runRecs, programs: programs.v || [], places, others: programsNow(asNow) }));
      const asNow = { programs: programs.v || [], params: params.map(x => x.v || null), suns };
      const todayBox = () => {
        const names = valveNames(asNow.params), ons = (programs.v || []).map((_, j) => programOn(asNow.params[j], suns[j]));
        const logs = Object.fromEntries(Object.entries(valveRecs).map(([d, r]) => [d, logOf(r.v, d)]).filter(([, l]) => l));
        const data = { records: runRecs, valveRecs: withSignals(logs, signals.v, names, today, minute), unread: Object.keys(valveRecs).filter(d => !logs[d]).map(Number), missed: false, noRuns: !!records.e, plan: 'known',
          fillRecs: Object.fromEntries(Object.entries(fillRecs).map(([d, r]) => [d, r?.v?.record || []])),
          programs: programsNow(asNow, switchedOnToday(cmds.v, today, farmLocal, c.id, programs.v), changedToday(cmds.v, today, farmLocal, c.id)), sun: suns.map(x => (x && !x.e ? sunOf(x.cst, x.en) : null)).find(Boolean) || null,
          hands: handStartsToday(cmds.v, today, farmLocal, c.id),
          // a kept copy of the status says what ran then, not now
          open: fresh ? (runList || []).filter(openValve).map(x => ({ name: String(x.PN ?? '').trim(), valve: String(x.VN ?? '').trim(), hand: byHand(x) })) : [] };
        const box = dayClock({ current: programs.v || [], data, day: today, now: minute, open: openIt, fills: fillRows(), cleans: cleanRows(), places, add: ctx.may ? addTo : null,
          colourFor: (par, p) => colourOf(p ? recipeOfProgram(p.ID) : recipeIn(par)),
          words: p => ({ what: [recipeWord(recipeOfProgram(p.ID), fromDay(p.ID)), places.length ? '' : valveIdsOf(parOf(p.ID)).map(d => names[d]).filter(Boolean).join(', ')].filter(Boolean).join(' · '), next: nextOf(p, fresh ? runList : null, c.statusAt, parOf(p.ID), suns[(programs.v || []).indexOf(p)]) }) });
        // of a kept copy it would say what ran then, not now
        if (fresh) sayUnlisted(farm, c, box, runList, programs.v);
        // what could not be read, on the clock (not only in the folded Runs): its shots are missing, not "not watered"
        const gaps = readGaps({ records, programs: programs.v || [], params, ons, valveRecs, day: today, minute });
        if (gaps.length) box.prepend(...gaps.map(g => { const n = el('div', 'note warn ir-gap', g.text + ' The refresh button at the top reads FarmNet again.'); n.dataset.gap = g.what; return n; }));
        gate(box);
        if (px.may) box.querySelectorAll('.ir-row.is-open[data-pid]').forEach(row => {
          const p = (programs.v || []).find(x => String(x.ID) === row.dataset.pid);
          if (!p || !ready(p.ID)) return;
          const par = parOf(p.ID);
          // the ✕: the same blocks as Delete… (switched on, running), said before anything is sent
          tagCmd(row, 'program_set', p.ID);   // the row opens the program (Save… there), and takes a dropped recipe
          const x = tagCmd(el('button', 'ir-x', '✕'), 'program_remove', p.ID); x.type = 'button'; x.title = `Delete "${p.NM}"`; x.setAttribute('aria-label', `Delete ${p.NM}`);
          // on as its switch says: a sun-cycle program by its periods (its EN is 0 all evening when P3 is off)
          // a sun-cycle program with no on/off periods set (its DIY list empty, as "test" on 16 Dec 2026) is on or off by its
          // one EN, as its switch and its row show; only a period list that could not be read counts as "on" (unknown)
          const sun = suns[(programs.v || []).indexOf(p)];
          const on = programOn(par, sun);
          x.onclick = e => { e.stopPropagation(); quickDelete(px, c, 'program', p, { on, running: running.has(String(p.NM).trim()) }); };
          x.onkeydown = e => e.stopPropagation();
          row.querySelector('.ir-label')?.append(x);
          // On / Off and Water now (owner, 15 Dec 2026)
          row.querySelector('.ir-label')?.append(programControls(px, c, p, par, { manual: manual.v, running, after: ctx.redraw, sunEn: sun?.en, sunErr: !!sun?.e }));
          // a recipe dropped on the row
          row.ondragover = e => { if (e.dataTransfer?.types?.includes('text/x-fn-recipe')) { e.preventDefault(); row.classList.add('is-drop'); } };
          row.ondragleave = () => row.classList.remove('is-drop');
          row.ondrop = e => {
            row.classList.remove('is-drop');
            const rid = e.dataTransfer?.getData('text/x-fn-recipe');
            const r = recipes.find(y => String(y.ID) === rid);
            if (!r) return;
            e.preventDefault();
            assignRecipe(px, c, p, par, r, recipes);
          };
        });
        foldOff(box, 'fbc_fn_irr_off');
        return box;
      };
      if (programs.e) k.append(bad(programs.e));
      else {
        if (!days.has(c.id)) days.set(c.id, { day: null, month: null, read: new Map(), reading: new Map() });
        const st = days.get(c.id), slot = el('div', 'ir-slot');
        slot.dataset.fnPart = 'programs';
        const say2 = t => { hint.textContent = t; hint.title = t; };
        const showDay = async () => {
          const day = st.day, done = node => { slot.classList.remove('is-reading'); slot.replaceChildren(node); };
          if (!day) {
            say2(px.may ? 'Press a program to see or change it.' : 'Press a program to see it.');
            done(todayBox()); return;
          }
          const kept = st.read.get(day);
          if (kept) drawDay(day, kept.data);
          const ask2 = { ...asNow, mixers: mixPars.length ? mixers : [], cleaners: cleaners.map(x => x.id) };
          // a day not read in full, or before a tank or a disinfector was known here, is asked again, once a minute at most
          const whole = kept?.whole && ask2.mixers.every(d => kept.data.fillRecs[d]) && ask2.cleaners.every(d => kept.data.cleanRecs[d]);
          if (!whole && !(kept && Date.now() - kept.at < 60000)) {
            if (!kept) {
              say2(`Reading ${dayName(day)}…`);
              // what is on screen stays, dimmed, until the day is read; a page just drawn again has nothing yet, and today's
              // clock would be the wrong day
              if (!slot.firstChild) slot.append(el('div', 'hint', `Reading ${dayName(day)}…`));
              slot.classList.add('is-reading');
            }
            // the page drawn again while this day is being read (every 5 s since 21 Dec 2026; FarmNet may need longer) waits for that read
            // instead of starting it over (19 Dec 2026)
            if (!st.reading.has(day)) {
              await new Promise(ok => setTimeout(ok, 300));      // ‹ pressed several times: only the last day is asked
              if (st.day !== day) return;
            }
            if (!st.reading.has(day)) st.reading.set(day, readDay(farm, c.id, ask2, day, kept?.data).finally(() => st.reading.delete(day)));
            let data;
            try { data = await st.reading.get(day); }
            catch (e) { if (st.day === day && !kept) { say2(''); done(bad(`${dayName(day)} could not be read: ${e.message}`)); } return; }
            st.read.set(day, { data, at: Date.now(), whole: !data.missed && data.plan !== 'unread' && data.records.every(r => r.ET) });   // a run still open: shown, and asked again
            if (st.day === day) drawDay(day, data);
          }
        };
        const drawDay = (day, data) => {
          say2('What was planned and what ran that day. Press a program to see it as it is set now.');
          const box = dayClock({ current: programs.v || [], data, day, fills: fillRows({ data, day }), cleans: cleanRows({ data, day }), places,
            colourFor: par => colourOf(recipeIn(par)), open: p => openIt(p) });
          foldOff(box, 'fbc_fn_irr_idle', data.plan === 'known' ? 'Not planned, did not run' : 'Did not run');
          gate(box);
          slot.classList.remove('is-reading'); slot.replaceChildren(box);
        };
        th.append(dayNav(st, showDay));
        showDay();
        // the bays read from the valves' names, until a person has confirmed them, valve by valve
        if (zones.e) k.append(el('div', 'note warn', `The bays were not read (${zones.e}): the programs are in FarmNet's order.`));
        const open2 = zones.v?.may_edit && !ctx.waits() ? toConfirm(places, systems) : [];
        if (open2.length) {
          const n = el('div', 'note ir-confirm', `${links.length ? `The bay of ${open2.length} valve${open2.length === 1 ? ' is' : 's is'}` : 'The bays are'} read from the valves' names on FarmNet. `), b = tagCmd(el('button', 'btn btn-sm', 'Check and confirm…'), 'save_valve_zones'); b.type = 'button';
          b.onclick = () => confirmBays(ctx, c, open2);
          n.append(b); k.append(n);
        }
        k.append(slot);
      }

      // a list FarmNet did not give, or no clock to have a line on: never out of sight (19 Dec 2026)
      const loose = programs.e ? mixPars : [];
      if (loose.length || mixUnknown) {
        const mh = el('div', 'fc-head fc-subhead');
        mh.append(el('h4', 'fc-sub', 'Tank filling'), el('div', 'spacer'), el('span', 'hint', 'The recipe of the programs that drink from this tank.'));
        k.append(mh);
        mixProgs.filter(m => m.e).forEach(m => k.append(bad(m.e)));
        if (loose.length) k.append(mixingRows(ctx, c, loose, recipes));
      }

      // the layout of before 18 Dec 2026 (owner, 18 Dec 2026): the water's way on top, the recipes open; the B8 strip
      // "Running now / Next start" reused the class of the clock's now line (.ir-now) and broke the clock
      const rh = el('div', 'fc-head fc-subhead');
      rh.append(el('h4', 'fc-sub', `Recipes · ${recipes.length}`), el('div', 'spacer'),
        el('span', 'hint', ctx.may ? 'Press a recipe to see it in full and change it.' : 'Press a recipe to see it in full.'));
      if (ctx.may && !formulas.e) {
        const nb = tagCmd(el('button', 'btn btn-sm', '＋ Add a recipe'), 'formula_add'); nb.type = 'button';
        nb.onclick = () => newRecipe(ctx, c, recipes, ctx.redraw);
        rh.append(nb);
      }
      k.append(rh);
      if (formulas.e) k.append(bad(formulas.e));
      else {
        // two groups: in use (an irrigation program, a mixing program, a mixer now) and the library
        const inUse = [], library = [];
        recipes.forEach(r => {
          const used = usersOf(r), mix = mixUsersOf(r), now = mixing.has(r.NM);
          const users = [...used, ...mix, ...(now ? ['a mixer now'] : held.has(r.NM) ? ['a mixer, waiting'] : [])];
          const wrap = el('div', 'ir-card-wrap');
          const cardEl = recipeCard(r, colourOf(r.NM), [...used, ...mix], now, () => openRecipe(ctx, c, r, users));
          wrap.append(cardEl);
          if (ctx.may) {
            tagCmd(cardEl, 'formula_set', r.ID);
            cardEl.draggable = true;
            cardEl.title = `Drag onto ${fills.length ? 'the day tank or ' : ''}a program on the clock to make it mix "${r.NM}"`;
            cardEl.ondragstart = e => { e.dataTransfer.setData('text/x-fn-recipe', String(r.ID)); e.dataTransfer.effectAllowed = 'link'; wrap.classList.add('is-dragging');
              if (fills.length) setTimeout(() => { if (wrap.classList.contains('is-dragging')) dropBar(ctx, c, fills, recipes); }, 0); };   // after it: Chrome ends a drag whose page changes at its start
            cardEl.ondragend = () => { wrap.classList.remove('is-dragging'); clearBar(); };
            const x = tagCmd(el('button', 'ir-x', '✕'), 'formula_remove', r.ID); x.type = 'button'; x.title = `Delete "${r.NM}"`; x.setAttribute('aria-label', `Delete ${r.NM}`);
            x.onclick = e => {
              e.stopPropagation();
              if (mixUnknown && !users.length) { toast('FarmNet did not list the mixing programs just now: open the recipe and use Delete… (FarmNet is checked again)', 'bad'); return; }
              quickDelete(ctx, c, 'recipe', r, { users });
            };
            wrap.append(x);
          }
          (users.length ? inUse : library).push(wrap);
        });
        const group = (title, items, empty) => {
          k.append(el('div', 'cx-kind-label ir-group', `${title} · ${items.length}`));
          const grid = el('div', 'ir-recipes');
          grid.append(...items);
          if (!items.length) grid.append(el('div', 'hint', empty));
          k.append(grid);
        };
        if (!recipes.length) k.append(el('div', 'hint', 'FarmNet holds no recipe.'));
        else {
          group('In use', inUse, 'No program uses a recipe.');
          // the recipes no program uses, under those in use, folded (owner, 17 Dec 2026: "the same for the recipes")
          if (library.length) {
            const lib = el('details', 'ir-gfold');
            lib.append(el('summary', 'cx-kind-label ir-group', `Not in use · ${library.length}`));
            const grid = el('div', 'ir-recipes'); grid.append(...library);
            lib.append(grid);
            lib.open = pref.get('fbc_fn_irr_library') === '1';
            lib.ontoggle = () => pref.set('fbc_fn_irr_library', lib.open ? '1' : '0');
            k.append(lib);
          }
          if (ctx.may) k.append(el('div', 'hint ir-drag-hint', `Drag a recipe onto ${fills.length ? 'the day tank, or onto ' : ''}a program on the clock, to make it mix that recipe.`));
        }
      }

      const recs = (runRecs || []).filter(r => String(r.ET || r.ST) >= range(at).start);
      // the count and the volume leave out the starts FarmNet refused with no water, as the clock does; the table below still lists them (heart-test 17 Dec 2026)
      const ran = recs.filter(r => !refused(r));
      const vol = ran.reduce((a, r) => a + (num(r.VLM) || 0), 0);
      const runs = el('details', 'ir-runs');
      const sum = el('summary', 'fc-head fc-subhead');
      sum.append(el('h4', 'fc-sub', records.e ? 'Runs · not read' : `Runs · ${ran.length} · ${fmtNum(vol, 2)} m³`), el('div', 'spacer'), seg);
      seg.onclick = e => e.stopPropagation();   // choosing the span does not fold the list
      runs.append(sum);
      runs.open = pref.get('fbc_fn_irr_runs') === '1';
      runs.ontoggle = () => pref.set('fbc_fn_irr_runs', runs.open ? '1' : '0');
      if (records.e) runs.append(bad(records.e));
      else runs.append(table(['Program', 'Mode', 'Start', 'End', 'Volume m³', 'How it ended'],
        recs.slice().sort((a, b) => String(b.ST).localeCompare(String(a.ST))).slice(0, 200).map(r => [r.NM, say(r.MD), r.ST, r.ET, r.VLM, say(r.SC)]), [4]));
      k.append(runs);
      k.append(deletedList(ctx, c, new Set((programs.v || []).map(p => Number(p.ID))), new Set(recipes.map(r => Number(r.ID)))));
      k.append(valvesSection(ctx, c));   // AI build mode P6 (0288)
      body.append(k);
    });
    body.append(rangesSection(ctx));    // once for the page (0288)
    // the last commands, folded (owner, 17 Dec 2026: they were on FarmNet's Overview, which went)
    const lc = el('details', 'card card-pad fc-card fn-last-cmds');
    // kept open across the re-read every 5 s (21 Dec 2026), as the other folds of the page
    lc.open = pref.get('fbc_fn_irr_cmds') === '1';
    lc.ontoggle = () => pref.set('fbc_fn_irr_cmds', lc.open ? '1' : '0');
    const ls = el('summary', 'fc-head');
    ls.append(el('h3', null, 'Last commands'), el('span', 'hint', log.e ? 'not read' : `${(log.v || []).length} most recent`), el('div', 'spacer'), link('#/farmnet/commands', 'All…'));
    const inner = logCard(ctx, log, '');
    inner.querySelector('.fc-head')?.remove();
    lc.append(ls, ...inner.childNodes);
    body.append(lc);
  }, { commands: true, quiet, liveFirst: true, parts: PARTS });
}
// which part of the page each list is for (shell.js, opts.parts); one not named here is for every part
const PARTS = { irrigation_programs: 'programs', irrigation_manual: 'programs', formulas: 'programs', program_param: a => `program:${a.proId}`, diy_get: a => `program:${a.proId}`,
  fert_programs: 'tanks', mix_param: 'tanks', disi_programs: 'tanks', disi_param: 'tanks', valve_groups: 'tanks',
  irrigation_records: 'history', fert_records: 'history', disi_records: 'history', source_history: 'history' };

// is a program on? programOn (windows-plan.js): one rule for the clock row, the ✕ and Farm view's irrigation boxes

// ═══ The water's way ════════════════════════════════════════════════════════
// FarmNet gives a tank's level (cm) and volume (m³) but not its height, so a tank is drawn against a full mark
// kept on this computer (300 cm until someone sets it): press the tank to set it.
const FULL_DEFAULT = 300;
const fullKey = (farm, t) => `fbc_fn_full_${farm.id}_${t.id}`;
const fullOf = (farm, t) => { const n = num(pref.get(fullKey(farm, t))); return n && n > 0 ? n : FULL_DEFAULT; };

// dress(tank, its node, its text, its full mark line): what the page adds to a tank a mixing program fills.
// now: where water runs (waterFlows)
// gear(tank, its node): the settings icon of a tank that refills by itself, or null
function waterPath(farm, s, colourOf, redraw, live, dress, settings, acts, now, gear) {
  const tanks = s.tankList || [], disi = s.disiList || [];
  const flow = el('div', 'ir-flow');
  const stage = (title, ...items) => {
    const items2 = items.flat().filter(Boolean);
    if (!items2.length) return null;
    const st = el('div', 'ir-stage');
    st.append(el('div', 'cx-kind-label', title));
    const row = el('div', 'ir-stage-items'); row.append(...items2);
    st.append(row);
    return st;
  };
  // the disinfected and non-disinfected tanks are not drawn (owner, 15 Dec 2026: "remove the disef and not disfect tanks
  // from this page" — FarmNet gives them no level reading); they stay out of "Other tanks" too
  // beside the tank's own button, not in it: a button holds no other
  const geared = (t, node) => {
    const g = gear?.(t, node);
    if (!g) return node;
    const w = el('div', 'ir-tank-w'); w.append(node, g);
    return w;
  };
  const water = stage('Water in', waterOrder(tanks.filter(t => t.type === T.RAW))
    // none into the RO and rain tank: the filtered water does not go there (owner, 19 Dec 2026); its room is left empty (20 Dec)
    .flatMap((t, i) => [!i ? null : isRo(t) ? el('span', 'ir-arr is-none') : arrow(), geared(t, tankView(farm, t, redraw))]));
  const mixing = stage('Mixing', (s.fertList || []).map((f, i) => mixerView(f, colourOf, mixingNow(s).filter(x => x.mixer === f.id && x.on), live.temp, now.fresh, acts(f, i))));
  const day = stage('Day tank', tanks.filter(t => t.type === T.DAY || t.type === T.ACID).map(t => geared(t, tankView(farm, t.type === T.DAY ? { ...t, probe: live.probe, airPump: live.airPump } : t, redraw, dress))));
  const plants = stage('To the plants', s.valve ? valveView(s.valve, colourOf, now.fresh) : null);
  const clean = stage('Cleaning', disi.map(d => cleanerView(d, settings)));
  const other = stage('Other tanks', tanks.filter(t => ![T.RAW, T.DAY, T.ACID, T.DISINFECTED, T.NOT_DISINFECTED].includes(t.type)).map(t => tankView(farm, t, redraw, dress)));
  // the valves over the day tank that feeds them (owner, 20 Dec 2026); an arrow beside each
  const halves = [plants, day].filter(Boolean);
  const split = halves.length ? el('div', 'ir-split') : null; split?.append(...(halves.length === 2 ? [plants, arrow(now.plants, 'u'), day] : halves));
  const beside = of => { const b = el('div', 'ir-arrs'); b.append(...halves.map(of)); return b; };
  const join = (a, node, b) => { if (b) { if (a) flow.append(node); flow.append(b); } };
  join(null, null, water);
  join(water, arrow(now.ro), mixing);
  join(mixing || water, beside(h => arrow(h === day ? now.tank : now.bays)), split);
  if (clean && live.chiller && day) {
    // the loop at the right of the day tank. Two ways out of the disinfector: straight back (Route A), or through the chiller to the
    // sump (Route B). The sump takes the plants' drain water too, over the two blocks, and pumps it all back, under them. It is
    // as tall as the three, so every line is straight. Calm: what is low for a sump is not known
    const loop = el('div', 'ir-loop'), two = el('div', 'ir-two');
    two.append(arrow(now.clean), arrow(now.back, 'l'));
    const sump = stage('Sump', tankView(farm, { id: 'sump', name: 'Sump', calm: true, dataList: live.sump === null ? [] : [{ N: 'Level', T: 52, U: 'cm', V: live.sump }] }, redraw));
    sump.classList.add('is-sump');
    loop.append(lane(now.plants, 'Irrigation valves', 'Sump', plants ? 'The drain water of the plants fed from the day tank' : ''), two, clean, arrow(now.cool),
      stage('Cooling', chillerView(live.chiller)), arrow(now.cool), sump,
      lane(now.pump, 'Sump', 'Day tank', now.pump === null ? 'The sump\'s way back to the day tank. Not known now: it is seen in the tank\'s level, not while the mixer fills it'
        : 'The sump pumps back to the day tank: seen in the tank\'s level, which then rises with its inlet closed', true));
    flow.append(loop);
  // without a chiller: nothing beside the valves
  } else {
    join(day, beside(h => (h === day ? arrow(now.clean) : el('span', 'ir-arr is-none'))), clean);
    if (live.chiller) join(clean, arrow(now.cool), stage('Cooling', chillerView(live.chiller)));
  }
  join(null, null, other);
  return flow;
}

const SVG = 'http://www.w3.org/2000/svg';
function drawn(cls, box, paths) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', box); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  paths.forEach(d => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p); });
  return s;
}
// the way the water goes: 'r' →, 'l' ←, 'u' ↑ ; flows: true it runs now (it flashes), false it does not, null FarmNet does not say
const WAYS = { r: ['0 0 28 24', ['M2 12 H26', 'M20 6 L26 12 L20 18']], l: ['0 0 28 24', ['M26 12 H2', 'M8 6 L2 12 L8 18']], u: ['0 0 24 28', ['M12 26 V2', 'M6 8 L12 2 L18 8']] };
const stateOf = flows => (flows ? ' is-lit' : flows === null ? ' is-unknown' : '');
function arrow(flows = false, way = 'r') {
  const a = el('span', `ir-arr${way === 'u' ? ' is-up' : ''}${stateOf(flows)}`);
  a.append(drawn('ir-arr-svg', ...WAYS[way]));
  if (flows !== false) a.title = flows ? 'Water runs here now' : 'Not known: FarmNet gives no reading now';
  return a;
}
// a long arrow along the loop, as wide as its room; left: it goes to the left. Its two ends are named where the blocks are not beside it
function lane(flows, from, to, title, left = false) {
  const n = el('div', `ir-lane${left ? ' is-left' : ''}${stateOf(flows)}`);
  const head = drawn('ir-lane-head', '0 0 12 16', [left ? 'M10 2 L3 8 L10 14' : 'M2 2 L9 8 L2 14']);
  n.append(el('span', 'ir-lane-end', from), el('i', 'ir-lane-line'), head, el('span', 'ir-lane-end', to));
  n.title = title; n.setAttribute('role', 'img'); n.setAttribute('aria-label', `${from} to ${to}: ${flows ? 'water runs now' : flows === null ? 'not known' : 'no water now'}`);
  return n;
}
const isRo = t => /\bRO\b|rain|osmos/i.test(t?.name || '');

const uvOf = list => { const u = (list || []).find(d => Number(d.T) === 33028 || Number(d.T) === 33029 || /UV/i.test(d.N)); return !u ? '—' : Number(u.V) === -100 ? 'off' : 'on'; };

function tankView(farm, t0, redraw, dress) {
  const t = { ...t0, name: chanLabel(t0.name) };   // the acid tank holds the pH Up solution (17 Dec 2026)
  const lv = valT(t.dataList, 52) || val(t.dataList, 'Level'), vol = valT(t.dataList, 33030) || val(t.dataList, 'Water Vol.');
  const tap = (t.dataList || []).find(d => Number(d.T) === -1);
  const level = num(lv?.V), full = fullOf(farm, t);
  const frac = level === null ? null : Math.max(0, Math.min(1, level / full));
  const b = el('button', 'ir-tank' + (level === null ? ' is-unknown' : '') + (frac !== null && frac < 0.2 && !t.calm ? ' is-low' : ''));
  b.type = 'button';
  b.title = level === null ? `${t.name}: FarmNet sends no level` : `${t.name}: ${level} cm of a full mark at ${full} cm (set on this computer — press to change)`;
  b.append(tankSvg(frac, Number(tap?.V) === 100));
  const txt = el('div', 'ir-tank-txt');
  txt.append(el('b', null, t.name));
  if (vol) txt.append(el('span', 'ir-tank-vol', show(vol.V, (vol.U || 'm3').replace('m3', 'm³'))));
  txt.append(el('span', 'hint', level === null ? 'no level reading' : `${level} cm${frac !== null ? ' · ' + Math.round(frac * 100) + ' %' : ''}`));
  if (tap) txt.append(el('span', 'pill ' + (Number(tap.V) === 100 ? 'ok' : ''), `${tap.N === 'Inlet' ? 'Inlet' : 'Refill'} ${Number(tap.V) === 100 ? 'open' : 'closed'}`));
  // whatever else FarmNet says of the tank (EC, temperature…), in small
  (t.dataList || []).filter(d => d !== lv && d !== vol && d !== tap).forEach(d => txt.append(el('span', 'hint', `${d.N} ${show(d.V, d.U)}`)));
  if (t.probe) txt.append(probeLine(t.probe));
  if (t.airPump) txt.append(airPumpLine(t.airPump.on));
  b.append(txt);
  const fullMark = done => {
    const d = drawer('Full mark', `${t.name} · on this computer only`);
    const i = el('input', 'input'); i.type = 'number'; i.min = '1'; i.max = '2000'; i.step = '1'; i.value = String(full);
    d.body.append(el('p', 'hint', 'FarmNet sends the level but not the height of the tank. The level at which this tank is full draws it to scale here; nothing is sent to FarmNet.'),
      field('Full at (cm)', i));
    const ok = el('button', 'btn btn-primary', 'Keep');
    ok.onclick = () => {
      const n = Math.round(Number(i.value));
      if (!(n >= 1 && n <= 2000)) { toast('1 to 2000 cm', 'bad'); return; }
      pref.set(fullKey(farm, t), n === FULL_DEFAULT ? null : String(n));
      d.close(); redraw(); done?.(n);
    };
    d.footer.append(ok);
  };
  b.onclick = () => { if (level !== null) fullMark(); };
  // a tank a mixing program fills opens that instead; its full mark is a line at the foot of the window
  dress?.(t0, b, txt, () => {
    const r = el('div', 'hint ir-mix-full'), say2 = n => `Drawn full at ${n} cm on this computer.`;
    if (level === null) { r.textContent = 'FarmNet sends no level for this tank.'; return r; }
    const w = el('span', null, say2(full)), x = el('button', 'btn btn-sm', 'Change…'); x.type = 'button';
    x.onclick = () => fullMark(n => { w.textContent = say2(n); });
    r.append(w, x);
    return r;
  });
  return b;
}

// the tank's oxygen probe: mg/L and the water's temperature there; amber outside the platform's own limits (table metric: oxygen
// under 6 mg/L, solution over 25 °C)
function probeLine({ o2, temp }) {
  const r = el('span', 'ir-tank-o2'), warm = temp !== null && temp > 25;
  r.append(el('b', o2 !== null && o2 < 6 ? 'ir-off' : null, o2 === null ? 'O₂ —' : `O₂ ${fmtNum(o2, 1)} mg/L`));
  if (temp !== null) r.append(el('span', warm ? 'ir-off' : 'hint', `${fmtNum(temp, 1)} °C`));
  r.title = o2 === null ? 'The oxygen probe in this tank gives no reading' : 'From the oxygen probe in this tank, as old as the rest of the page. Amber: oxygen under 6 mg/L, or water over 25 °C';
  return r;
}

// the day tank's air pump: ON / OFF from its switch, a dash with no reading
function airPumpLine(on) {
  const r = el('span', 'pill ' + (on ? 'ok' : ''), `Air pump ${on === null ? '—' : on ? 'ON' : 'OFF'}`);
  r.title = on === null ? 'The air pump\'s switch gives no reading' : 'The air pump of this tank, from its switch on FarmNet, as old as the rest of the page';
  return r;
}

// a tank, drawn: the vessel, the water to its level with a wave, and a drop falling in when the inlet is open
function tankSvg(frac, filling) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 84'); svg.setAttribute('class', 'ir-tank-svg'); svg.setAttribute('aria-hidden', 'true');
  const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([a, v]) => n.setAttribute(a, v)); svg.append(n); return n; };
  const top = 8, bottom = 80, h = bottom - top;
  mk('rect', { x: 4, y: top, width: 56, height: h, rx: 8, class: 'ir-vessel' });
  if (frac !== null) {
    const y = bottom - h * frac;
    const clipId = 'irc' + Math.random().toString(36).slice(2, 8);
    const defs = mk('defs', {}); const cp = document.createElementNS(NS, 'clipPath'); cp.setAttribute('id', clipId);
    const cr = document.createElementNS(NS, 'rect'); [['x', 4], ['y', top], ['width', 56], ['height', h], ['rx', 8]].forEach(([a, v]) => cr.setAttribute(a, v));
    cp.append(cr); defs.append(cp);
    const g = mk('g', { 'clip-path': `url(#${clipId})` });
    const w = document.createElementNS(NS, 'path');
    w.setAttribute('d', `M0 ${y} q8 -3 16 0 t16 0 t16 0 t16 0 V${bottom + 2} H0 Z`);
    w.setAttribute('class', 'ir-water');
    g.append(w);
    [0.25, 0.5, 0.75].forEach(m => mk('line', { x1: 52, x2: 60, y1: bottom - h * m, y2: bottom - h * m, class: 'ir-tick' }));
  }
  if (filling) mk('path', { d: 'M32 0 q-4 6 0 8 q4 -2 0 -8 Z', class: 'ir-drop' });
  return svg;
}

// one measure: its value, its target when it has one, and the scale under them — the mixer and the disinfector alike
const reading = d => { const n = num(d?.V); return n === null || NO_SENSOR(n) ? null : n; };
function measure(label, v, { t = null, scale, unit = '', dp = 2, far = Infinity }) {
  const row = el('div', 'ir-meas');
  row.append(el('span', 'hint', label), el('b', v !== null && t !== null && Math.abs(v - t) > far ? 'ir-off' : null, `${v === null ? '—' : fmtNum(v, dp)}${unit ? ' ' + unit : ''}`),
    el('span', 'hint', t === null ? '' : `target ${fmtNum(t, 2)}`));
  const w = el('div'); w.append(row, gauge(scale, t, v));
  return w;
}
const EC_LINE = { scale: EC_SCALE, unit: 'mS/cm', far: 0.2 }, PH_LINE = { scale: PH_SCALE, far: 0.3 }, TEMP_LINE = { scale: TEMP_SCALE, unit: '°C', dp: 1 };
function flowLine(list) {
  const fl = val(list, 'Flow');
  if (!fl) return [];
  const r = el('div', 'ir-meas'); r.append(el('span', 'hint', 'Flow'), el('b', null, show(fl.V, (fl.U || '').replace('m3', 'm³'))));
  return [r];
}

// the disinfector: the mixer's own measures, its UV lamp, and ✎ its settings (cleaning.js)
function cleanerView(d, settings) {
  const m = el('div', 'ir-machine ir-cleaner'), list = d.dataList, uv = uvOf(list), st = Number(d.status);
  const h = el('div', 'fc-unit-head');
  h.append(el('b', null, d.name));
  if (uv !== '—') {
    const hours = num(val(list, 'Lamp Usage Time')?.V);
    const b = el('span', 'ir-uv' + (uv === 'on' ? ' is-on' : ''));
    b.append(drawn('ir-uv-svg', '0 0 24 24', ['M8.5 12 a3.5 3.5 0 1 0 7 0 a3.5 3.5 0 1 0 -7 0', 'M12 2 V5', 'M12 19 V22', 'M2 12 H5', 'M19 12 H22', 'M4.9 4.9 L7 7', 'M17 17 L19.1 19.1', 'M4.9 19.1 L7 17', 'M17 7 L19.1 4.9']),
      el('span', null, `UV ${uv}`));
    b.title = `The UV lamp is ${uv}${hours === null ? '' : ` · ${hours} h of use`}`;
    h.append(b);
  }
  h.append(el('span', 'pill ' + (d.run ? 'ok' : st ? 'warn' : ''), d.run ? 'Running' : st === 1 ? 'Paused' : st === 2 ? 'Stopped' : 'Idle'));
  const pen = el('button', 'btn btn-ghost btn-sm ir-pen', '✎'); pen.type = 'button';
  pen.title = 'Its settings: days, times, and the chiller\'s temperatures'; pen.setAttribute('aria-label', `Settings of ${d.name}`);
  pen.onclick = () => settings(d);
  h.append(pen);
  m.append(h);
  (d.disiList || []).slice(0, 2).forEach(x => {
    const r = el('div', 'ir-now-recipe'), word = say(x.ST);
    r.append(el('span', null, String(x.N || 'Program')), el('span', 'hint', [d.run && word === 'Running' ? '' : word, d.run && x.TM ? `${x.TM} left` : ''].filter(Boolean).join(' · ')));
    m.append(r);
  });
  const temp = measure('Temp', reading(val(list, 'Water Temp')), TEMP_LINE);
  // FB1, 17 and 19 Dec 2026: from 25 to 30 °C within four minutes of the lamp, the day tank still at 23.5
  if (uv === 'on') temp.title = 'The UV lamp warms this probe: it is not the day tank\'s temperature';
  m.append(measure('EC', reading(val(list, 'EC')), EC_LINE), measure('pH', reading(val(list, 'pH')), PH_LINE), temp, ...flowLine(list));
  return m;
}

// the chiller: not a device of FarmNet, only the route the water takes through it
function chillerView(c) {
  const m = el('div', 'ir-machine ir-chiller' + (c.on ? ' is-on' : ''));
  m.append(drawn('ir-chiller-svg', '0 0 24 24', ['M12 2 V22', 'M3.3 7 L20.7 17', 'M3.3 17 L20.7 7', 'M9 3.5 L12 6 L15 3.5', 'M9 20.5 L12 18 L15 20.5']),
    el('b', null, 'Chiller'), el('span', 'pill ' + (c.on ? 'ok' : ''), c.on === null ? '—' : c.on ? 'On' : 'Off'), el('span', 'hint', c.text));
  m.title = 'On while Route B is open: FarmNet opens it when the water in the disinfector gets too warm. The water then goes through the chiller and the sump before it comes back, so the day tank cools slowly. On Route A it goes straight back to the day tank';
  return m;
}

// runs: what it mixes now, the day tank's filling too: at its foot, a dot of the recipe's colour that flashes; nothing while it
// rests, the line's room kept so that the block does not jump (owner, 20 Dec 2026). temp: its water's temperature in ℃ (its EC probe's), or null: the line is left out
function stopIcon(ctx, c) {
  const b = tagCmd(el('button', 'ir-act is-stop is-urgent'), 'irrigation_stop'); b.type = 'button'; b.append(icon('stopRun'));
  b.title = 'Stop the run…: the irrigation running now. The programs stay on and start again at their next time';
  b.setAttribute('aria-label', 'Stop the run…');
  b.onclick = () => stop(ctx, c, null);
  return b;
}
function mixerView(f, colourOf, runs, temp, fresh, acts = []) {
  const m = el('div', 'ir-machine ir-mixer');
  const h = el('div', 'fc-unit-head'); h.append(el('b', null, f.name), el('span', 'pill ' + (f.run ? 'ok' : Number(f.status) ? 'warn' : ''), f.run ? 'Mixing' : Number(f.status) === 1 ? 'Paused' : Number(f.status) === 2 ? 'Stopped' : 'Idle'));
  if (acts.length) { const a = el('span', 'ir-acts'); a.append(...acts); h.append(a); }
  m.append(h);
  const of = n => reading(val(f.dataList, n));
  m.append(measure('EC', of('EC'), { ...EC_LINE, t: of('EC Target') }), measure('pH', of('pH'), { ...PH_LINE, t: of('pH Target') }));
  if (temp !== null) m.append(measure('Temp', temp, TEMP_LINE));
  m.append(...flowLine(f.dataList));
  if (f.next && f.next !== '----') m.append(el('div', 'hint', `next mixing ${short(f.next)}`));
  const use = el('div', 'ir-use'); use.append(...runs.map(x => running(x.recipe === WATER_NAME ? 'var(--accent)' : colourOf(x.recipe), x.recipe, [x.to && `to ${x.to}`, x.left && `${x.left} left`], fresh)));
  m.append(use);
  return m;
}
// what runs now in a block: a dot in its colour, flashing while FarmNet's answer is of now, its name and the rest in small
function running(rc, name, rest, fresh) {
  const r = el('div', 'ir-now-recipe'); r.style.setProperty('--rc', rc);
  r.append(el('span', `ir-dot${fresh ? ' is-live' : ''}`), el('b', null, name), el('span', 'hint', rest.filter(Boolean).join(' · ')));
  return r;
}

// The list may be minutes older than the status (shell.js SLOW): a program just added or renamed on FarmNet is in the status only. So
// the list is read again before a program is called gone, at most once in 5 min for the same names; not read: nothing is said
const askedLists = new Map();   // farm|centre → { at, names, list }
function sayUnlisted(farm, c, box, runList, listed) {
  const out = unlisted(runList, listed), key = `${farm.id}|${c.id}`;
  const put = xs => box.prepend(...xs.map(x => unlistedRow(x, c.statusAt)));
  const gone = out.filter(x => !x.hand), names = gone.map(x => x.name).sort().join('|');
  put(out.filter(x => x.hand));
  if (!gone.length) return;
  const had = askedLists.get(key), still = list => put(unlisted(runList, list).filter(x => gone.some(g => g.name === x.name)));
  if (had && had.names === names && Date.now() - had.at < 5 * 60000) { if (had.list) still(had.list); else had.wait?.then(still, () => {}); return; }
  const mine = { at: Date.now(), names, list: null };
  mine.wait = askNow(farm, 'irrigation_programs', { id: c.id }).then(list => { if (!Array.isArray(list) || !list.length) throw new Error('no list'); mine.list = list; return list; });
  askedLists.set(key, mine);
  mine.wait.then(still, () => { if (askedLists.get(key) === mine) askedLists.delete(key); });
}
// what the controller runs that is not in FarmNet's program list: said over the programs, to read (irrigation-records.js unlisted)
function unlistedRow(x, at) {
  const n = el('div', 'note ' + (x.hand ? '' : 'warn') + ' ir-unlisted'), m = tod(x.tm);
  const clock2 = m === null || !at ? '' : new Date(at + m * 60000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' });
  const when = x.open ? `watering now${clock2 ? `, until about ${clock2}` : ''}` : /interval|间隔/i.test(x.state) ? `between two irrigations${clock2 ? `, its countdown ends about ${clock2}` : ''}` : /paus|stop|暂停|停止/i.test(x.state) ? x.state.toLowerCase() : 'waiting for its turn';
  n.append(el('b', null, x.name), document.createTextNode(` · ${[x.hand ? 'started by hand' : '', when, x.valves.join(', ')].filter(Boolean).join(' · ')}`));
  if (!x.hand) n.append(el('div', 'hint', 'FarmNet is still running this program, but it is no longer in its program list (deleted or renamed there), so it cannot be changed here. Stop it on FarmNet before you add it again, or the two may both water.'));
  return n;
}

// the valves open now, nothing while all are closed (owner, 20 Dec 2026): what waits is told by the programs below
function valveView(v, colourOf, fresh) {
  const m = el('div', 'ir-machine ir-valve');
  const list = (v.runList || []).filter(openValve);
  // FarmNet keeps it running between two shots of a cycle too
  const h = el('div', 'fc-unit-head'); h.append(el('b', null, v.name || 'Irrigation'), el('span', 'pill ' + (v.run && list.length ? 'ok' : ''), !v.run ? 'Idle' : list.length ? 'Watering' : 'Waiting'));
  m.append(h);
  const known = t => !!t && !/^-+$/.test(t);
  // the day tank's water has no recipe of its own there: the accent, as on the clock
  list.slice(0, 6).forEach(x => { const rc = colourOf(x.FA); m.append(running(rc === 'var(--text-faint)' ? 'var(--accent)' : rc, x.PN, [known(x.VN) && x.VN, known(x.TM) && `${x.TM} left`], fresh)); });
  if (list.length > 6) m.append(el('div', 'hint', `and ${list.length - 6} more`));
  // FarmNet's status says paused (1) or stopped (2); its "pause" field is not a pause countdown: on 15 Dec 2026 it held
  // ~59 min, unmoving, with status 0 while the programs ran — the minutes are shown only with status 1
  const st = Number(v.status);
  if (st === 1) m.append(el('div', 'pill warn', v.pause > 0 ? `paused · ${Math.round(v.pause / 60)} min left` : 'paused'));
  else if (st === 2) m.append(el('div', 'pill warn', 'stopped'));
  return m;
}

// ═══ Today on the clock ═════════════════════════════════════════════════════
// the time to a program's next water, from the centre's running list (its countdown, read `at`), else FarmNet's own next start
function nextOf(p, runList, at, par, sun) {
  const mine = (runList || []).filter(x => String(x?.PN ?? '').trim() === String(p.NM ?? '').trim()), open = mine.find(openValve), wait = mine.find(x => !byHand(x) && /interval|间隔/i.test(String(x?.ST ?? '')));
  const left = x => { const m = tod(x?.TM); return m === null || !at || Date.now() - at > 600000 ? null : String(farmLocal(new Date(at + m * 60000).toISOString())); };
  if (open) { const t = left(open); return `watering now${t ? `, until ${t.slice(11, 16)}` : ''}`; }
  let t = wait ? left(wait) : null;
  // a sun-cycle program: the countdown holds only until its period ends
  const rs = t && isSunCycle(par) && sun && !sun.e ? sunOf(sun.cst, sun.en) : null;
  if (rs) {
    const sec = s => Number(s.slice(11, 13)) * 3600 + Number(s.slice(14, 16)) * 60, read = String(farmLocal(new Date(at).toISOString()));
    const says = sec(t) + (t.slice(0, 10) > read.slice(0, 10) ? 86400 : 0), plan = planFromFarmnet(p, par, { ...sun, isDrain: () => false, isWeather: () => false });
    const x = nextShot(plan, rs, pausesOf(sun.cst), sec(read), says);
    t = x === null ? null : String(farmLocal(new Date(at + (x - sec(read)) * 1000).toISOString()));
  }
  if (t) return `next about ${t.slice(0, 10) === nowLocal().slice(0, 10) ? '' : `${dayName(t.slice(0, 10))} `}${t.slice(11, 16)}`;
  const nx = String(p.NX ?? '').trim();
  return /^\d{4}-\d{2}-\d{2} \d/.test(nx) ? `next ${nx.slice(0, 10) === nowLocal().slice(0, 10) ? nx.slice(11, 16) : short(nx)}` : /^\d{1,2}:\d{2}/.test(nx) ? `next ${nx}` : '';
}
const byHand = x => /manual|手动/i.test(String(x?.MD ?? ''));
// The programs switched off, under the ones on, folded (owner, 17 Dec 2026: "put all program off under the programs on
// with collapsible window"). Off as the row's switch says (is-off, from clock); in the order of the bays too;
// open or folded as this computer last left it.
function foldOff(box, key, title = 'Off') {
  const off = [...box.querySelectorAll(':scope > .ir-row.is-off[data-pid]:not(.is-fill), :scope > .ir-row.is-off.is-gone')];
  if (!off.length) return;
  const d = el('details', 'ir-gfold ir-gfold-off');
  d.append(el('summary', 'cx-kind-label ir-group', `${title} · ${off.length}`));
  const rows = el('div', 'ir-gfold-rows'); rows.append(...off);
  d.append(rows);
  d.open = pref.get(key) === '1';
  d.ontoggle = () => pref.set(key, d.open ? '1' : '0');
  box.insertBefore(d, box.querySelector(':scope > .ir-special') || box.querySelector(':scope > .ir-key'));
}


// one tank as a few numbers, for Farm view's plan (8 Dec 2026): the same reading as tankView, without the drawing
export function tankReading(farm, t) {
  const lv = valT(t.dataList, 52) || val(t.dataList, 'Level'), vol = valT(t.dataList, 33030) || val(t.dataList, 'Water Vol.');
  const tap = (t.dataList || []).find(d => Number(d.T) === -1);
  const level = num(lv?.V), full = fullOf(farm, t);
  return { id: t.id, name: t.name, type: Number(t.type), level, full, frac: level === null ? null : Math.max(0, Math.min(1, level / full)),
    vol: vol ? num(vol.V) : null, volUnit: (vol?.U || 'm3').replace('m3', 'm³'), inlet: tap ? Number(tap.V) === 100 : null };
}
export { uvOf };
