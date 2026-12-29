// Boot, sign-in, farm switcher, router. Everything else is a page module.
import { getSession, signIn, signInPin, BOX, signOut, me, select, rpc,
         connection, onConnection, newPage, reconnect, pruneData } from './api.js';
import { el, toast, icon, avatar, pref, setPhotos, loading, setFarmTz, setMyRoles, closeAllDrawers, busy, fmtDate, fmtTime } from './ui.js';
import { roleLabel } from './people.js';
import { apiBusy, changeMark, copySavedAt, hasTable, rpcOnce } from './api.js';
import { saveCopies, firstWait, oneTab, AGAIN } from './offline-copies.js';
import { watchForUpdates, VERSION, finishUpdate, checkForUpdate, updateNow } from './update.js';
import { forgetPass } from './cameras.js';
import { drop3d } from './farmnet3d.js';
import { forgetFarmnet, farmnetHealth, resetFarmnetHealth } from './farmnet/shell.js';   // FarmNet's kept answers (farmnet.js re-exports it; the shell imports this anyway)
import { initAssistant, assistantFarmChanged, forgetAssistant, assistantReady, assistantRouteChanged } from './assistant.js';
import { initStrip, stripRouteChanged, forgetStrip, toggleStrip } from './op-strip.js';
import { liveOpen } from './live.js';
import { loadCatalog } from './catalog.js';
import { loadFamilies } from './families.js';
import { openSettings, applyTheme, startPage, renderFarmSettings } from './settings.js';
import { moved } from './moved.js';             // the old addresses (MOVED_TAB, MOVED_SEC)
import { installMore, installCards, tabList } from './narrow.js';
import { kioskOn } from './screen.js';             // the three sizes, touch, kiosk (13 Dec 2026)
import { readPests, readSignals } from './today.js';   // what the rail's numbers count (D2, 18 Dec 2026)
import { forgetSignals, installMenuAlerts, setSignals } from './menu-alerts.js';
import { installJump } from './jump.js';        // search and jump, Ctrl+K (D3, 18 Dec 2026)
import { installShortcuts } from './shortcuts.js';
import { installNotify } from './notify.js';
import { refillRows, refillsOf } from './farmnet/refill-state.js';
import { installUndo } from './undo.js';          // Saved · Undo for 10 s (D5, 18 Dec 2026)

// ── the pages load on their first visit (E4, owner 17 Dec 2026) ───────────────────────────────────────────────────
// Only the shell above is imported before the first screen (index.html preloads exactly it: check-console.mjs
// --write-preload). Each page is `lazy(() => import('./x.js'), 'renderX')`: the same call as before, its module asked
// the first time it is drawn — and the start page's as soon as the console starts (preloadStartPage). Every module
// stays in sw.js's list, so offline (the farm box, the wall) nothing changes. A module that cannot load (a release
// came out while this tab was open, and the new page asks the old ui.js for something new) offers the update.
// check-console.mjs checks that each named export exists.
class PageLoadError extends Error {}
const lazy = (load, name) => {
  const draw = async (...a) => {
    let m, wait = null;
    // the first visit on a slow line: the page's code is still on its way, and an empty page says nothing (stress test 22 Dec 2026)
    const box = a[0], late = setTimeout(() => { if (box?.isConnected && !box.childNodes.length) box.append(wait = loading('Opening the page…')); }, 300);
    try { m = await load(); } catch (err) { throw new PageLoadError(err?.message || String(err)); } finally { clearTimeout(late); wait?.remove(); }
    return m[name](...a);
  };
  draw.load = load;
  return draw;
};
const renderTeam = lazy(() => import('./team.js'), 'renderTeam');
const renderWeek = lazy(() => import('./week.js'), 'renderWeek');
const renderFarm = lazy(() => import('./farm.js'), 'renderFarm');
const renderCrops = lazy(() => import('./crops.js'), 'renderCrops');
const renderCropCalendar = lazy(() => import('./dashboard.js'), 'renderCropCalendar');
const renderOverview = lazy(() => import('./farmview/index.js'), 'renderOverview');
const renderCameraPage = lazy(() => import('./camerapage.js'), 'renderCameraPage');
const renderProcedures = lazy(() => import('./procedures.js'), 'renderProcedures');
const renderCropDb = lazy(() => import('./cropdb.js'), 'renderCropDb');
const renderMaintenance = lazy(() => import('./maintenance.js'), 'renderMaintenance');
const renderPurchasing = lazy(() => import('./purchasing.js'), 'renderPurchasing');
const renderPrices = lazy(() => import('./prices.js'), 'renderPrices');
const renderNetwork = lazy(() => import('./network.js'), 'renderNetwork');
const renderRoadmapBoard = lazy(() => import('./roadmap.js'), 'renderRoadmapBoard');
const renderRoadmapQuestions = lazy(() => import('./roadmap.js'), 'renderRoadmapQuestions');
const renderDevReports = lazy(() => import('./dev-reports.js'), 'renderDevReports');
const renderPresentations = lazy(() => import('./presentations.js'), 'renderPresentations');
const renderIssues = lazy(() => import('./issues.js'), 'renderIssues');
const renderOperations = lazy(() => import('./operations.js'), 'renderOperations');
const renderFeedback = lazy(() => import('./feedback.js'), 'renderFeedback');
const renderScouting = lazy(() => import('./scouting.js'), 'renderScouting');
const renderRobotMap = lazy(() => import('./robotmap.js'), 'renderRobotMap');
const renderIpmPrograms = lazy(() => import('./treatments.js'), 'renderIpmPrograms');
const renderIpmProducts = lazy(() => import('./treatments.js'), 'renderIpmProducts');
const renderHarvest = lazy(() => import('./harvest.js'), 'renderHarvest');
const renderFarmLog = lazy(() => import('./farmlog.js'), 'renderFarmLog');
const renderBay = lazy(() => import('./bay.js'), 'renderBay');
const renderOrders = lazy(() => import('./orders.js'), 'renderOrders');
const renderMoney = lazy(() => import('./money.js'), 'renderMoney');
const renderForecast = lazy(() => import('./forecast.js'), 'renderForecast');
const renderValidation = lazy(() => import('./validation.js'), 'renderValidation');
const renderBaskets = lazy(() => import('./baskets.js'), 'renderBaskets');
const renderFarmnet = lazy(() => import('./connect.js'), 'renderFarmnet');
const renderHeatmap = lazy(() => import('./connect.js'), 'renderHeatmap');
const renderGrowth = lazy(() => import('./connect.js'), 'renderGrowth');
const renderCounting = lazy(() => import('./connect.js'), 'renderCounting');
const renderDevices = lazy(() => import('./connect.js'), 'renderDevices');
const renderFnIrrigation = lazy(() => import('./farmnet.js'), 'renderFnIrrigation');
const renderAiPlace = lazy(() => import('./ai-place.js'), 'renderAiPlace');   // Farm setup › AI (B3, 17 Dec 2026)

const $ = id => document.getElementById(id);
const FARM_KEY = 'fbc_farm';

// The rail's icons, the brand mark and the sign-out button are named in the
// markup and drawn here, so the SVGs live in one place (ui.js).
document.querySelectorAll('[data-icon]').forEach(n => n.prepend(icon(n.dataset.icon)));
installMore(); installCards();
// the page name as a tooltip, for when a narrow window folds the rail to icons
document.querySelectorAll('.rail a').forEach(a => { a.title = a.textContent.trim(); });

// The rail is icons only since 19 Nov 2026 (the menu folded to them before); the name shows on hover.
// The zoom of the top bar went with it: the browser's own zoom (Ctrl + / −) does the same.
pref.set('fbc_rail', null); pref.set('fbc_zoom', null);

// the person's menu, on their picture at the foot of the rail: who, which role, Sign out
const meMenu = $('meMenu'), meBtn = $('meBtn');
function setMeMenu(open) { meMenu.hidden = !open; meBtn.setAttribute('aria-expanded', String(open)); }
meBtn.addEventListener('click', e => { e.stopPropagation(); setMeMenu(meMenu.hidden); });
document.addEventListener('click', e => { if (!meMenu.hidden && !meMenu.contains(e.target)) setMeMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !meMenu.hidden) { setMeMenu(false); meBtn.focus(); } });

let farms = [];          // every unit this account may open
let choices = [];        // what the switcher offers: a site for sister units (0.7.158), else the unit
let farm = null;         // the site or the unit open now
let myUserId = null;
let myUser = null;
let myRoles = [];
let myWorkerId = null;   // the signed-in person's own worker row, when they have one

applyTheme();

// ── the map of the console (0.7.70) ────────────────────────────────────────
// Seven sections, one per responsibility — Dashboard, Tasks, Grow, IPM, Office,
// Maintenance, Farm setup — each with tabs across the top. The procedures are
// not one page any more: each library shows its own family (the crop ones
// live in the Crop library). Addresses read #/section/tab; the old one-word
// addresses still open the right place (moved.js).
const LIB = {
  // the recurring pest rounds (sticky traps, scouting) are crop routines too (owner, 24 Sept 2026);
  // a Pest & disease treatment started by a person stays under IPM programs only
  // Grow › Procedures (0.7.109): the routines and the crop-plan procedures in one list, filtered by how they repeat
  grow: { title: 'Procedures', keep: p => p.family === 'Agriculture'
      && (p.category !== 'Pest & disease' || p.frequency === 'Routine'),
    blurb: 'All the growing work: the rounds on a schedule (irrigation, nutrients and water, climate, sanitation, scouting), what each crop needs with the crop plan (sowing, transplanting, harvesting, clearing), and what is done when needed.' },
  ipm: { title: 'Pest & disease procedures', keep: p => p.category === 'Pest & disease',
    blurb: 'Scouting, the sticky-trap round, treatments: every Pest & disease procedure.' },
  office: { title: 'Farm management', keep: p => p.family === 'Office',
    blurb: 'The office procedures: admin, orders and deliveries, the weekend remote check.' },
  maintenance: { title: 'Preventive maintenance', keep: p => p.family === 'Maintenance',
    blurb: 'The maintenance procedures the equipment rules call, at their own interval.' },
};
const lib = key => (c, f, ctx) => renderProcedures(c, f, LIB[key]);

// ── a tab of chips (design review, 17 Dec 2026: A6, A7, A11, A13) ───────────────────────────────────────────────
// One tab whose chips each draw one or more of the pages that were tabs of their own. The chip is the address's third
// part (#/dashboard/decide/feedback); no chip in the address is the first one. A part is [key, label, draws, title];
// a draw is [render, mod, kind]: kind 'overview' or 'work' is a unit's page on a site (drawn once a unit, as
// renderUnits does; mod = [module, export] loads a copy of the module per unit), null a page the units share.
// What follows the chip in the address is the part's own argument (#/farm/devices/cameras/D1 opens camera D1).
const chipOf = (parts, arg) => parts.find(p => p[0] === String(arg || '').split('/')[0]) || parts[0];
const kindOfPart = p => p[2].some(d => d[2] === 'overview') ? 'overview' : p[2].some(d => d[2] === 'work') ? 'work' : null;
function chipTab(sec, tabKey, label, parts) {
  const draw = async (view, f, ctx) => {
    const part = chipOf(parts, ctx.arg);
    const arg = String(ctx.arg || '').split('/').slice(part[0] === String(ctx.arg || '').split('/')[0] ? 1 : 0).join('/');
    const chips = el('div', 'chips tab-chips');
    chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', label);
    parts.forEach(([k, name, , title]) => {
      const c = el('button', 'chip' + (k === part[0] ? ' on' : ''), name);
      c.type = 'button';
      c.setAttribute('aria-pressed', String(k === part[0]));
      if (title) c.title = title;
      c.onclick = () => { if (k !== part[0]) location.hash = `#/${sec}/${tabKey}/${k}`; };
      chips.append(c);
    });
    view.append(chips);
    const boxes = part[2].map(() => view.appendChild(el('div', 'tab-part')));
    const sub = { ...ctx, arg };
    await Promise.all(part[2].map(async ([fn, mod, kind], i) => {
      try {
        if (f.site && kind) await drawUnits(boxes[i], f, sec, kind, fn, mod, arg);
        else await fn(boxes[i], f, sub);
      } catch (err) { if (boxes[i].isConnected) boxes[i].replaceChildren(err instanceof PageLoadError ? updateOffer(err) : el('div', 'note bad', err.message)); }
    }));
  };
  draw.parts = parts;
  return draw;
}
// the unit buttons' meaning on a page: an overview (Both), a working page (one unit), or shared (greyed)
function pageKind(sec, tab, arg) {
  if (tab[2]?.parts) return kindOfPart(chipOf(tab[2].parts, arg));
  return PAGE_KIND[`${sec}/${tab[0]}`];
}

const ROBOT_TAB = 'Matthew';      // the robot's page, until its own name is known
const SECTIONS = {
  dashboard: { title: 'Dashboard', tabs: [
    // no Today since 28 Dec 2026 (owner: redundant): its numbers stand on the Overview, left of the Map (farmview/side.js)
    ['overview', 'Overview', renderOverview], ['calendar', 'Crop calendar', renderCropCalendar],
    // To decide (A6): Issues and Feedback in one tab — Feedback (0.7.186, migration 0189) drawn once for a site, its rows
    // say the unit; the issues one unit after the other, as before
    ['decide', 'To decide', chipTab('dashboard', 'decide', 'To decide', [
      ['all', 'All', [[renderIssues, ['./issues.js', 'renderIssues'], 'work'], [renderFeedback, null, null]]],
      ['issues', 'Failed steps', [[renderIssues, ['./issues.js', 'renderIssues'], 'work']],
        'The issues: failed checklist steps, and what somebody raised'],
      ['feedback', 'Feedback', [[renderFeedback, null, null]], 'What people said on the phone about a task, a procedure or the app'],
    ])],
    // the operation log (0286, console 0.19.00; operations.js); called History since
    // 17 Dec 2026 (C2: "Timeline" is the crop planner's), the address keeps its name
    ['timeline', 'History', renderOperations]] },
  week: { title: 'Tasks', tabs: [['board', 'Tasks', renderWeek], ['team', 'Team', renderTeam]] },
  grow: { title: 'Grow', tabs: [
    ['planner', 'Crop planner', renderCrops], ['library', 'Crop library', renderCropDb], ['procedures', 'Procedures', lib('grow')],
    // Check the plan (A7): Forecast review (0136) and Field validation (0137), each a chip
    ['check', 'Check the plan', chipTab('grow', 'check', 'Check the plan', [
      ['forecast', 'Forecast review', [[renderForecast, ['./forecast.js', 'renderForecast'], 'work']], 'Confirm each batch, or correct its days to harvest and its kg'],
      ['validation', 'Field validation', [[renderValidation, ['./validation.js', 'renderValidation'], 'work']], 'Corrections proposed from the field'],
    ])],
    // Harvest (A3): the yield against plan on top (was Dashboard › Yield), the cuts below
    ['harvest', 'Harvest', renderHarvest],
    // Farm log (28 Dec 2026): what was picked, drained, sprayed, planted and ordered; #/log opens it too. A bay's own page has no
    // tab of its own until it is open (#/bay/<zone id>)
    ['log', 'Farm log', renderFarmLog], ['bay', 'Bay', renderBay, { hidden: true }]] },
  // Pest & diseases (0096): the daily scouting report first, then the traps and the programs; the address stays #/ipm
  // Pest & diseases (0.7.101): one page — the dashboard, the open cases, the reports by date → zone → photo —
  // and the procedures; the trap setup is behind the page's "Traps…" button
  // The page is called Scouting since 12 Oct 2026 (was Pest & diseases); the procedure category keeps its name
  // Library (A11, 17 Dec 2026): the IPM library (0197, 0.7.199), its products and the procedures, three chips of one tab
  ipm: { title: 'Scouting', tabs: [['scouting', 'Scouting', renderScouting],
    // the robot's own page (29 Dec 2026): its maps, its walks, the plants of a day. A tab only where a robot is registered, under its first name (readRobots)
    ['robot', ROBOT_TAB, renderRobotMap, { hidden: () => robots.id !== farm?.id || !robots.any }],
    ['library', 'Library', chipTab('ipm', 'library', 'Library', [
      ['programs', 'IPM programs', [[renderIpmPrograms, null, null]]],
      ['products', 'Products', [[renderIpmProducts, null, null]]],
      ['procedures', 'Procedures', [[lib('ipm'), null, null]]],
    ])]] },   // the Traps tab is in the report (0.7.174), the robot too (0.7.184)
  office: { title: 'Office', tabs: [
    // Sell is the basket planner since 0.7.141; the market prices are Market. Customers open from Orders (A2), Stock is a
    // chip of Buy & stock (A1), the gallery opens from Scouting and from a product's label (A12) — 17 Dec 2026
    ['market', 'Market', renderPrices], ['sell', 'Sell', renderBaskets], ['orders', 'Orders', renderOrders],
    ['buy', 'Buy & stock', renderPurchasing], ['money', 'Money', renderMoney], ['management', 'Procedures', lib('office')]] },
  maintenance: { title: 'Maintenance', tabs: [
    ['equipment', 'Equipment', renderMaintenance], ['preventive', 'Procedures', lib('maintenance')]] },
  // FarmNet (0272, 5 Nov 2026): the controller itself, live, through the edge function farmnet; its admin and farm manager send commands
  farmnet: { title: 'FarmNet', tabs: [
    // no Overview since 17 Dec 2026 (owner): it said again what Irrigation says; its last commands are on Irrigation, folded.
    // Cameras went to Farm setup › Devices (A13) and Commands to Dashboard › History, filtered on FarmNet (A8)
    ['irrigation', 'Irrigation', renderFnIrrigation]] },
    // no Climate since 21 Dec 2026 (owner: redundant with Farm view, which shows each zone live; its Setpoints… editor is in Farm
    // view's device window and opens from a zone's box)
    // no Alarms since 29 Dec 2026 (owner): a button beside FarmNet's age on Irrigation (sensors.js alarmsChip)
    // no Sensors since 29 Dec 2026 (owner): a graph folded under Irrigation, any sensor on it (farmnet/explorer.js)
  // Farm setup: the zones; what was Connections (0.7.142, migration 0130: fed by the ingest endpoint) since 17 Dec 2026 (A5)
  // — Devices & API with the fixed cameras (A13), Counting, and Heat map, Crop growth, FarmNet & sensors once a camera or
  // a sensor has sent something; the farm's own settings (B2) and its AI (B3) for those who manage its people
  farm: { title: 'Farm setup', tabs: [['zones', 'Zones & positions', renderFarm],
    ['devices', 'Devices', chipTab('farm', 'devices', 'Devices', [
      ['devices', 'Devices & API', [[renderDevices, null, 'work']]],
      ['cameras', 'Cameras', [[renderCameraPage, null, null]], 'The fixed cameras, live'],
    ])],
    ['counting', 'Counting', renderCounting], ['heatmap', 'Heat map', renderHeatmap], ['growth', 'Crop growth', renderGrowth],
    ['farmnet', 'FarmNet & sensors', renderFarmnet],
    ['settings', 'Settings', renderFarmSettings], ['ai', 'AI', renderAiPlace]] },
  // Company (A9, 17 Dec 2026): the franchisor's pages and the reports, one rail icon — All FarmBoxes; the company roadmap
  // (0292; Presentations 0294), the franchisor's alone; the reports sent from Naked Heart (0298, owner 2 Dec 2026), for the
  // franchisor and each farm's admins. Dev › "Archive · old Overview" went (A10): the old overview still draws itself on
  // the Overview of a unit with no site plan (farmview/index.js).
  company: { title: 'Company', tabs: [['farms', 'All units', renderNetwork],
    ['roadmap', 'Roadmap', renderRoadmapBoard], ['questions', 'Questions for the team', renderRoadmapQuestions],
    ['presentations', 'Presentations', renderPresentations], ['reports', 'Bug reports', renderDevReports]] },
};
// Tabs only some people may open (0092): People is for the unit's Admin and Farm manager,
// the franchisee's admin and the franchisor. The database asks the same question
// (app.may_manage_people), so hiding the tab is a courtesy, not the lock.
function mayManagePeople() {
  if (!farm) return false;
  return myRoles.some(r => r.role === 'franchisor_admin'
    || (r.role === 'franchisee_admin' && r.org_id && r.org_id === farm.org_id)
    || (r.farm_id === farm.id && (r.role === 'farm_admin' || r.role === 'farm_manager')));
}
const mayMoney = () => !!farm && (mayManagePeople() || myRoles.some(r => r.farm_id === farm.id && r.role === 'office'));
const isFranchisor = () => myRoles.some(r => r.role === 'franchisor_admin');
// All FarmBoxes: whoever has more than one to choose from, and the franchisor (no picker in the top bar since 19 Nov 2026)
const mayUnits = () => choices.length > 1 || isFranchisor();
const TAB_GATE = {
  'office/money': mayMoney,
  'farm/farmnet': () => hasData('farmnet'), 'farm/heatmap': () => hasData('heatmap'), 'farm/growth': () => hasData('growth'),
  // Farm setup › Settings and › AI have no gate (verifier 18 Dec 2026): the gear held them for everybody before, read-only where the
  // database refuses a change, and "Read every answer aloud" is a choice of this device for anybody
  // the roadmap is the franchisor's alone and the reports whoever manages a farm's people: the database refuses anybody else
  'company/farms': mayUnits, 'company/roadmap': isFranchisor, 'company/questions': isFranchisor,
  'company/presentations': isFranchisor, 'company/reports': () => mayDev(),
};
// a tab that shows only while it is open, or by a question of its own
const tabHidden = t => typeof t[3]?.hidden === 'function' ? t[3].hidden() : !!t[3]?.hidden;
const tabsOf = sec => SECTIONS[sec].tabs.filter(([key]) => !TAB_GATE[`${sec}/${key}`] || TAB_GATE[`${sec}/${key}`]());

// Heat map, Crop growth and FarmNet & sensors show once a camera or a sensor has sent something (A5): one row asked of
// each table, for the site's units, when Farm setup is opened (again after ten minutes). Not known yet, or a read that
// failed: shown, as before.
const SEEN_TABLE = { farmnet: 'reading', heatmap: 'camera_presence', growth: 'camera_growth' };
let seen = { id: null, at: 0, has: {} };
const hasData = key => seen.id !== farm?.id || seen.has[key] !== false;
const seenFresh = () => !!farm && seen.id === farm.id && Date.now() - seen.at < 600_000;
async function readSeen() {
  const f = farm;
  if (!f) return;
  const ids = unitsOf(f).map(u => u.id).join(',');
  const has = {};
  await Promise.all(Object.entries(SEEN_TABLE).map(async ([k, t]) => {
    try { has[k] = (await select(t, `select=farm_id&farm_id=in.(${ids})&limit=1`)).length > 0; }
    catch { has[k] = true; }
  }));
  if (farm === f) seen = { id: f.id, at: Date.now(), has };
}

// Scouting's robot page shows where a robot is registered: asked once a farm when Scouting is opened, beside the page, the tab drawn when it answers
let robots = { id: null, any: false };
async function readRobots() {
  const f = farm;
  if (!f || robots.id === f.id) return;
  // its tables came after its page (20261229100000): where they are not in the database yet, no tab
  if (!(await hasTable('robot_walk')) || farm !== f) return;
  const rows = await select('device', `select=name&kind=eq.robot&farm_id=in.(${unitsOf(f).map(u => u.id).join(',')})&order=active.desc,name&limit=1`).catch(() => null);
  if (farm !== f || !rows) return;                 // not answered: asked again at the next visit
  robots = { id: f.id, any: rows.length > 0 };
  SECTIONS.ipm.tabs.find(t => t[0] === 'robot')[1] = String(rows[0]?.name || '').trim().split(/\s+/)[0].slice(0, 16) || ROBOT_TAB;      // "Matthew Paxton": Matthew
  const { sec, tab } = currentRoute();
  if (robots.any && sec === 'ipm') paintTabs(sec, tab);
}

// ── one site, two units (0.7.158) ───────────────────────────────────────────
// Sister units (farm.sister_group) are ONE site in the switcher — "FarmLab + FarmBox1".
// The pages the units share (Tasks, Office, People, the libraries) are drawn once for the
// site; the pages that differ carry a unit selector and show one unit at a time (29 Dec 2026). Only Office's Money and
// Orders ('overview') can show Both: each unit's view in turn, under its heading in the unit's colour.
// Nothing is merged in the database: the units keep their zones, codes and settings.
const PAGE_KIND = {
  // one unit at a time since 29 Dec 2026 (owner: "Overview, Harvest, Scouting etc. show one unit at a time; Office keeps Both")
  'dashboard/overview': 'work', 'dashboard/calendar': 'work',
  'grow/harvest': 'work', 'ipm/scouting': 'work', 'office/money': 'overview', 'office/orders': 'overview',
  'farm/farmnet': 'work', 'farm/heatmap': 'work', 'farm/growth': 'work', 'farm/counting': 'work',
  'ipm/robot': 'work',
  'grow/planner': 'work', 'grow/log': 'work', 'maintenance/equipment': 'work', 'dashboard/timeline': 'work', 'farm/zones': 'work',
  // FarmNet: one controller per unit (the farm's code names its secrets), so one unit at a time
  'farmnet/irrigation': 'work',
  // a tab of chips (chipTab) says it for each chip: To decide, Check the plan, Farm setup › Devices (the cameras are
  // not a unit's page: they get the site and show every unit's cameras — Farm view links FarmBox1's)
};
// Both loads the page's module once per unit (./x.js?unit=…): each copy keeps its own state
const PAGE_MOD = {   // the pages that can draw both units
  'office/money': ['./money.js', 'renderMoney'], 'office/orders': ['./orders.js', 'renderOrders'],
};
const unitsOf = f => f?.site ? f.units : f ? [f] : [];

// ── which units, in the tool bar (19 Nov 2026) ───────────────────────────────────
// One choice for every page of the site, kept on this device (it was one per page, a bar on each page, until 19 Nov 2026).
// `sel` is the units switched on — Office's Money and Orders show each of them in turn (Both when they are all on); `focus`
// is the one every other unit's page opens (Overview, Scouting, the planner, Farm setup), the last one pressed. A page both units share
// (Tasks, Office, the libraries) shows the buttons greyed: it is the same for all of them.
// FarmNet keeps a unit of its own (owner, 5 Nov 2026, again 19 Nov 2026): one controller per unit, and only Box1 has
// one — the site's choice opened FarmNet on Lab, "no controller", and FarmNet looked gone. Its tabs share
// `fbc_unit_farmnet` (the key from before the new shell, so the unit chosen then is kept); pressing a unit there
// changes FarmNet only.
const OWN_FOCUS = { farmnet: 'fbc_unit_farmnet' };
const shortName = u => (u.name || u.code || '').replace(/^farm(?=[a-z])/i, '') || u.name;
function unitState(site, sec = null) {
  const ids = site.units.map(u => u.id);
  let st = null;
  try { st = JSON.parse(pref.get('fbc_units_' + site.id) || 'null'); } catch { /* none */ }
  let sel = (st?.sel || []).filter(i => ids.includes(i));
  // a unit that joined the site after the choice was kept comes on (it was left off until pressed)
  if (st?.known) sel = ids.filter(i => sel.includes(i) || !st.known.includes(i));
  if (!sel.length) sel = ids.slice();
  const focus = sel.includes(st?.focus) ? st.focus : sel[0];
  const own = OWN_FOCUS[sec] && pref.get(OWN_FOCUS[sec]);
  if (OWN_FOCUS[sec]) return { sel, focus: ids.includes(own) ? own : focus, own: true };
  return { sel, focus };
}
const keepUnitState = (site, st) => pref.set('fbc_units_' + site.id, JSON.stringify({ ...st, known: site.units.map(u => u.id) }));

function paintUnitPick(kind, sec) {
  const box = $('unitPick');
  box.textContent = '';
  box.hidden = !farm?.site;
  if (!farm?.site) return;
  const site = farm, st = unitState(site, sec);
  box.classList.toggle('shared', !kind);
  box.title = !kind ? 'This page is the same for every unit of the site'
            : kind === 'work' ? 'This page shows one unit at a time' : 'Lab, Box1 or both';
  // one choice among the units and Both — nothing is switched on or off one by one any more (19 Nov 2026).
  // A working page shows one unit at a time: Both is greyed there.
  const all = site.units.map(u => u.id);
  const both = st.sel.length === all.length;
  site.units.forEach(u => {
    const b = el('button', 'unit-btn'); b.type = 'button';
    const d = el('span', 'unit-dot'); d.style.background = u.badge_colour || 'var(--text-muted)';
    b.append(d, el('span', null, shortName(u)));
    b.title = u.name;
    const on = kind === 'work' ? u.id === st.focus : !both && st.sel.length === 1 && st.sel[0] === u.id;
    b.setAttribute('aria-pressed', String(on));
    b.disabled = !kind;
    b.onclick = () => {
      let { sel, focus, own } = unitState(site, sec);
      if (kind === 'work' && own) {
        if (u.id !== focus) { pref.set(OWN_FOCUS[sec], u.id); route(); }
        return;
      }
      if (kind === 'work') {
        if (u.id === focus) return;
        focus = u.id;
        if (!sel.includes(u.id)) sel = [u.id];
      } else {
        if (sel.length === 1 && sel[0] === u.id) return;
        sel = [u.id]; focus = u.id;
      }
      keepUnitState(site, { sel, focus });
      route();
    };
    box.append(b);
  });
  // Both only where it can mean something (owner, 29 Dec 2026: "remove the Both option from all pages except the common
  // ones"): not on a page that shows one unit at a time, where it was only ever greyed
  if (kind === 'work') return;
  const bb = el('button', 'unit-btn'); bb.type = 'button';
  bb.append(el('span', null, all.length > 2 ? 'All' : 'Both'));
  bb.title = 'Every unit of the site, each in turn';
  bb.setAttribute('aria-pressed', String(kind !== 'work' && both));
  bb.disabled = !kind || kind === 'work';
  bb.onclick = () => {
    const { sel, focus } = unitState(site, sec);
    if (sel.length === all.length) return;
    keepUnitState(site, { sel: all, focus });
    route();
  };
  box.append(bb);
}

let routeArg = '';        // the address's third part, for the page drawn now (currentRoute)
const renderUnits = (page, site, key, tab, kind) => drawUnits(page, site, key.split('/')[0], kind, tab[2], PAGE_MOD[key], routeArg);
// a unit's page on a site: the unit in focus (a working page), or each unit switched on in turn under its heading
async function drawUnits(page, site, sec, kind, fn, mod, arg) {
  const { sel, focus } = unitState(site, sec);
  page.textContent = '';
  const ctx = { switchFarm, reloadFarms: loadFarms, site, arg };
  if (kind === 'work') return fn(page, site.units.find(u => u.id === focus), ctx);
  const units = site.units.filter(u => sel.includes(u.id));
  if (units.length === 1) return fn(page, units[0], ctx);
  const [path, name] = mod;
  await Promise.all(units.map(async u => {
    const block = el('section', 'unit-block');
    block.style.setProperty('--u', u.badge_colour || 'var(--text-muted)');
    block.dataset.unit = shortName(u);
    const head = el('div', 'unit-head');
    head.append(el('span', 'unit-badge', u.badge_label || u.code), el('b', null, u.name));
    const inner = el('div', 'unit-inner');
    block.append(head, inner);
    page.append(block);
    // the ?unit= URL is new to this visit, so it comes from the network: after a release, the new page module into
    // this old page, whose ui.js/api.js may lack what it imports (review 16 Nov 2026) — offer the update, not a fault
    let m;
    try { m = await import(`${path}?unit=${u.id}`); }
    catch (err) { inner.textContent = ''; inner.append(updateOffer(err)); return; }
    try { await m[name](inner, u, ctx); }
    catch (err) { inner.textContent = ''; inner.append(el('div', 'note bad', err.message)); }
  }));
}

// ── the page's actions, in the tool bar (19 Nov 2026) ─────────────────────────────
// A page still builds its head with pageHead(title, blurb, ...buttons) (ui.js); the buttons are lifted from it into
// the row under the tabs, so every page has its actions in the same place. Watching the page instead of asking each
// page to call something: a page that draws its head again later (after a save, a filter) is followed by itself.
// With several units on, each unit's buttons come under its own name.
let actsQueued = false;
let lastAiKey = '';   // the page and units the assistant's chips were last drawn for
function collectActions() {
  actsQueued = false;
  const groups = [], bar = [];
  $('page').querySelectorAll('.page-head').forEach(h => {
    const acts = h._acts;
    // a button marked tb-refresh goes to the tool bar, before the unit buttons (FarmNet's Refresh, no text); remembered on
    // the head, because once lifted it is no longer among the head's buttons
    // (29 Dec 2026) so does a block of the page marked tb-lift, drawn with this head (FarmNet › Irrigation's zone chips), before it
    if (acts && !h._bar) {
      const lift = [...(h.parentElement?.querySelectorAll(':scope > :not(.page-head) > .tb-lift') || [])];
      const l = [...lift, ...acts.querySelectorAll(':scope > .tb-refresh')];
      if (l.length) h._bar = l;
    }
    if (h._bar) bar.push(...h._bar);
    if (!acts || !acts.childElementCount) return;
    const g = el('div', 'act-group');
    const blk = h.closest('.unit-block');
    if (blk) {
      const tag = el('span', 'act-unit', blk.dataset.unit || '');
      tag.style.setProperty('--u', blk.style.getPropertyValue('--u'));
      g.append(tag);
    }
    g.append(acts);
    groups.push(g);
  });
  $('pageActions').replaceChildren(...groups);
  $('tbRefresh').replaceChildren(...bar);
  paintActionsRow();
}
const paintActionsRow = () => { $('actions').hidden = !$('pageActions').childElementCount && $('upd').hidden; };
new MutationObserver(() => {
  if (actsQueued) return;
  actsQueued = true;
  queueMicrotask(collectActions);
}).observe($('page'), { childList: true, subtree: true });
// the head's height as --head-h, for what is sized to the window under it (the planner board, the Tasks people column)
new ResizeObserver(() => document.documentElement.style.setProperty('--head-h', Math.round($('head').getBoundingClientRect().height) + 'px')).observe($('head'));
// the update slot shares the row: the row shows when either has something
new MutationObserver(paintActionsRow).observe($('upd'), { attributes: true, attributeFilter: ['hidden'] });

function updateOffer(err) {
  const n = el('div', 'note bad');
  n.append(el('div', null, 'This view could not load: a newer version of the console is probably out. Update to see it.'),
           el('div', 'hint', err?.message || String(err)));
  const go = el('button', 'btn btn-primary', 'Update now');
  go.type = 'button';
  go.onclick = async () => {
    go.disabled = true;
    const latest = (await checkForUpdate())?.version;
    if (latest && latest !== VERSION) updateNow(latest); else location.reload();
  };
  n.append(go);
  return n;
}

// ── sign in ────────────────────────────────────────────────────────────────
// On the farm box (api.js BOX) the form asks for the person's entrance-screen PIN, not an e-mail and a password
function boxSigninForm() {
  const email = $('si-email'), pass = $('si-pass');
  email.required = false; email.closest('.field').hidden = true;
  pass.inputMode = 'numeric'; pass.autocomplete = 'off'; pass.maxLength = 4; pass.pattern = '[0-9]{4}';
  pass.closest('.field').querySelector('label').textContent = 'Your PIN (the one of the entrance screen)';
  const small = $('signinForm').querySelector('.brand small');
  if (small) small.textContent = 'Farm box — offline mode';
}
if (BOX) boxSigninForm();
// a strip on every page of the farm box, so nobody takes it for heart.nkd.farm
function boxStrip() {
  if (!BOX || document.getElementById('box-strip')) return;
  const s = el('div', null, 'Farm box — offline mode · Farm view and FarmNet › Irrigation work here; the rest waits for the internet');
  s.id = 'box-strip';
  s.setAttribute('role', 'status');
  s.className = 'box-strip';
  document.body.append(s);
}

function showSignin(message) {
  $('shell').hidden = true;
  $('signin').hidden = false;
  const err = $('si-err');
  err.hidden = !message;
  if (message) err.textContent = message;
  (BOX ? $('si-pass') : $('si-email')).focus();
}

$('signinForm').addEventListener('submit', async e => {
  e.preventDefault();
  const go = $('si-go');
  busy(go, true, 'Signing in…');
  $('si-err').hidden = true;
  try {
    if (BOX) await signInPin($('si-pass').value.trim());
    else await signIn($('si-email').value.trim(), $('si-pass').value);
    $('si-pass').value = '';
    await start();
  } catch (err) {
    if (BOX) $('si-pass').value = '';
    showSignin(BOX ? err.message : err.status === 400 ? 'That e-mail and password do not match.' : err.message);
  } finally {
    busy(go, false);
  }
});

// the assistant's conversations stay with the person who had them (they may hold Money or People answers)
function forgetConversations() {
  // the kept copies first: with the panel open, forgetAssistant() repaints at once and read the conversation just
  // forgotten back from the storage — it stayed on screen for the next person (review 13 Oct 2026)
  // fbc_ai_… the per-page copies before 0.17.00, fbc_aic_… the one conversation per person and farm since (verifier, 21 Nov 2026);
  // the device's own settings (panel open, read all answers) stay
  try { Object.keys(localStorage).filter(k => (k.startsWith('fbc_ai_') || k.startsWith('fbc_aic_')) && k !== 'fbc_ai_open' && k !== 'fbc_ai_read_all').forEach(k => localStorage.removeItem(k)); }
  catch { /* storage off: nothing kept either */ }
  forgetAssistant();
  try { forgetStrip(); } catch (e) { console.warn('history strip', e); }
}
// the next person on this tab starts from nothing (review 3 Oct 2026): with `booted` still true from
// the last person, a start that failed on the network was never retried and a reconnect drew the
// last person's farm with the new token
function resetState() {
  dotSeen = { id: null, at: 0, mark: -1 }; railNums = { id: null, at: 0 }; forgetSignals();
  booted = false; farm = null; farms = []; choices = []; myRoles = []; setMyRoles([]);
  startError = null; startRetried = false; bootBar = null;
  liveOpen(null);
  $('unitPick').hidden = true; $('pageActions').textContent = '';
  setMeMenu(false);   // its Sign out is inside it: the next person found it open with their name (verifier, 19 Nov 2026)
  lastAiKey = '';
  seen = { id: null, at: 0, has: {} };
}
// Every way a session ends goes through here (review 16 Nov 2026: each path cleared a different part): Sign out, a
// session refused at start or in the middle of the day, a sign-out or another person's sign-in in another tab.
function endSession(message) {
  warming.clear(); warmTried.clear(); warmNotBefore = 0;   // the next person on this tab gets their own offline copies
  forgetConversations();
  drop3d();
  forgetFarmnet();  // FarmNet's kept answers are the last person's too
  forgetPass();    // the camera's pass was the last person's
  signOut();
  resetState();
  // after the sign-out: a drawer's own "on close" (a reload of its page) then finds nobody signed in and does nothing
  closeAllDrawers();
  location.hash = '';
  showSignin(message);
}
function doSignOut() { endSession(); }
$('signout').addEventListener('click', doSignOut);
// signed in in another tab while this one shows the form (api.js): this one opens too
addEventListener('fbc:session-started', () => { if (!$('signin').hidden && getSession()) start(); });
// a session refused in the middle of the day: back to the form, the offline copies cleared (0.7.112)
// a page shows the copy kept on this computer because the fresh read was refused (api.js openFast)
let staleShown = 0;
addEventListener('fbc:stale', e => {
  if (Date.now() - staleShown < 10_000) return;       // one notice for a page's several reads
  staleShown = Date.now();
  toast('Showing the copy kept on this computer — the fresh read failed: ' + e.detail, 'bad');
});
addEventListener('fbc:session-ended', () => {
  if ($('shell').hidden) return;
  endSession('Your session has ended. Sign in again.');
});

// ── the gear ───────────────────────────────────────────────────────────────
$('settingsBtn').addEventListener('click', () => {
  const pill = $('envPill');
  openSettings({
    user: myUser || { id: myUserId, email: '' },
    workerId: myWorkerId,
    name: $('whoName').textContent,
    roleText: pill.textContent,
    roleTone: pill.classList.contains('ok') ? 'ok' : pill.classList.contains('warn') ? 'warn' : '',
    isFranchisor: myRoles.some(r => r.role === 'franchisor_admin'),
    signOut: doSignOut,
    refresh: () => { if (farm) route(); },
    farms: choices,        // the switcher's list: sister units as one site (0.7.162)
    farmId: farm?.id,
    switchFarm,
  });
});

// ── the farm switcher ──────────────────────────────────────────────────────
// RLS decides what comes back: a farm manager sees one row, the franchisor
// sees every FarmBox in the world. Same query either way.
async function loadFarms() {
  // A FarmBox in setup has to be reachable, or a unit commissioned five
  // minutes ago cannot be configured: it is exactly the farm somebody needs
  // to open. Its state is shown beside the name rather than hidden.
  farms = await select('farm',
    'select=id,name,code,status,org_id,operating_days,sister_group,badge_label,badge_colour,created_at,currency,nursery_default,timezone&status=in.(active,setup)&order=name');
  // sister units are one site (0.7.158): oldest first, its id the home unit's
  const groups = new Map();
  farms.filter(f => f.sister_group).forEach(f => { if (!groups.has(f.sister_group)) groups.set(f.sister_group, []); groups.get(f.sister_group).push(f); });
  const sites = [...groups.values()].filter(g => g.length > 1).map(g => {
    const units = g.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    return { ...units[0], name: units.map(u => u.name).join(' + '), code: units.map(u => u.code).join('+'), site: true, units };
  });
  const inSite = new Set(sites.flatMap(s => s.units.map(u => u.id)));
  choices = [...sites, ...farms.filter(f => !inSite.has(f.id))].sort((a, b) => a.name.localeCompare(b.name));
  // this tab's own FarmBox first, when it has one: the list is read again after some saves (Farm setup, a new
  // unit), and the kept choice may by then be another tab's — the page used to follow it (13 Oct 2026)
  const wanted = farm?.id || pref.get(FARM_KEY);
  farm = choices.find(f => f.id === wanted) || sites.find(s => s.units.some(u => u.id === wanted)) || choices[0] || null;
  // no picker in the top bar any more (19 Nov 2026): another FarmBox is chosen on All FarmBoxes (or in Settings),
  // so the rail shows that page to whoever has more than one to choose from
  paintUnitsLink();
}
// Dev reports (0298): whoever manages the people of a farm (app.may_manage_people) — the database decides which reports
const mayDev = () => myRoles.some(r => r.role === 'franchisor_admin' || (r.role === 'franchisee_admin' && r.org_id)
  || ((r.role === 'farm_admin' || r.role === 'farm_manager') && r.farm_id));
// Company (A9, 17 Dec 2026): one icon for All FarmBoxes, the roadmap and the bug reports, shown when one of its tabs is
function paintUnitsLink() {
  const show = tabsOf('company').length > 0;
  $('companyLink').hidden = !show;
  $('franchisorSep').hidden = !show;
}

// What am I here? Franchisor first — it outranks anything farm-level.
const readMyRoles = () => select('membership', `select=role,farm_id,org_id&user_id=eq.${myUserId}&active=is.true`);
// pending: the rows already asked for (the start-up reads them beside the FarmBoxes); the pill needs the farm either way
async function paintMyRole(pending) {
  const pill = $('envPill');
  try {
    const rows = await (pending || readMyRoles());
    myRoles = rows;
    setMyRoles(rows);
    const franchisor = rows.some(r => r.role === 'franchisor_admin');
    const here = rows.find(r => r.farm_id === farm?.id);
    pill.textContent = franchisor ? 'Franchisor admin'
                     : here ? roleLabel(here.role) + ' here'
                     : 'No role here';
    pill.className = 'pill' + (franchisor || here ? ' ok' : ' warn');
    pill.hidden = false;
    $('meBtn').title = $('whoName').textContent + ' · ' + pill.textContent;
  } catch { myRoles = []; setMyRoles([]); pill.hidden = true; }
  paintUnitsLink();   // never the previous farm's or person's roles
}

// Switching FarmBox from anywhere: the picker, or a row on All FarmBoxes.
function switchFarm(id) {
  const next = choices.find(f => f.id === id) || choices.find(f => f.site && f.units.some(u => u.id === id));
  if (!next) return;
  farm = next;
  pref.set(FARM_KEY, farm.id);
  // no hashchange (0.7.162): it drew the dashboard once with the old unit's roles before paintMyRole answered
  history.replaceState(null, '', '#/dashboard/overview');
  resetFarmnetHealth();   // the rail's plug: what this FarmBox's FarmNet says, not the last one's
  paintMyRole().then(() => { route(); warm(); assistantFarmChanged(); });
}


// ── connected / offline ────────────────────────────────────────────────────
// At the foot of the rail, always (top right until 19 Nov 2026): a person has to know whether what is on screen is live
// before acting on it. Offline, a bar under the top says how old it is.
const clock = t => {
  const today = fmtDate(t) === fmtDate(Date.now());
  return (today ? '' : fmtDate(t) + ', ') + fmtTime(t);
};

function paintConnection({ phase, attempt, attempts, savedAt }) {
  const n = $('net');
  // Redrawn only when the phase changes, so the Connecting bar keeps its
  // place and fills smoothly from one attempt to the next.
  if (n.dataset.phase !== phase) {
    n.dataset.phase = phase;
    n.textContent = '';
    n.className = 'rail-btn net ' +
      (phase === 'online' ? 'is-online' : phase === 'connecting' ? 'is-connecting' : 'warn');
    const word = phase === 'online' ? 'Connected' : phase === 'connecting' ? 'Connecting…' : 'Offline';
    n.append(icon(phase === 'offline' ? 'cloudOff' : 'cloud'), el('span', 'sr-only', 'Database: ' + word));   // a cloud since 29 Dec 2026: FarmNet has the plug beside it
    if (phase === 'connecting') {
      const track = el('span', 'net-bar');
      track.append(el('i'));
      n.append(track);
    }
    n.disabled = phase !== 'offline';
  }
  if (phase === 'connecting') {
    const fill = n.querySelector('.net-bar i');
    void fill.offsetWidth;        // start the transition from where it is now
    fill.style.width = (attempt / attempts * 100) + '%';
    n.title = `No answer from the server — trying again (${attempt} of ${attempts})`;
  } else {
    n.title = phase === 'online' ? 'Database: connected — everything on screen is live'
                                 : 'Database: offline — read only. Click to try to connect again.';
  }

  const online = phase !== 'offline';
  const bar = $('offlineBar');
  bar.hidden = online;
  bar.textContent = online ? '' :
    'Offline — read only. ' + (savedAt
      ? `Showing what this device saved at ${clock(savedAt)}. `
      : 'Pages opened while connected can still be read. ') +
    'Changes need a connection.';
}
paintConnection(connection());
$('net').addEventListener('click', () => reconnect());

// FarmNet's connection, beside the database's (29 Dec 2026): what this tab last heard from FarmNet, on any page (shell.js).
// Not shown until FarmNet has been asked once in this tab (a farm with no FarmNet never shows it). Green: answered in the last
// two minutes; yellow: an older answer, or only a kept copy; red: FarmNet does not answer (the broken link named when known).
// A click opens FarmNet.
function paintFarmnet() {
  const b = $('fnNet'), h = farmnetHealth();
  if (!h.asked) { b.hidden = true; return; }
  b.hidden = false;
  const age = h.at ? Date.now() - h.at : Infinity;
  const st = h.down ? 'down' : age < 120000 ? 'ok' : 'warn';
  if (b.dataset.st !== st) { b.dataset.st = st; b.className = 'rail-btn fn-net is-' + st; b.replaceChildren(icon('plug')); }
  const via = h.via === 'farm' ? 'the FarmNet PC at the farm' : h.via === 'cloud' ? "FarmNet's cloud" : null;
  const word = st === 'down' ? (h.link || 'FarmNet is not answering') : st === 'ok' ? 'FarmNet: live' : 'FarmNet: not updated lately';
  b.title = word + (h.at ? ` — last answer ${clock(h.at)}${via ? ' through ' + via : ''}` : '') + '. Click to open FarmNet.';
  b.setAttribute('aria-label', word);
}
window.addEventListener('fb:farmnet', paintFarmnet);
setInterval(paintFarmnet, 30000);
$('fnNet').addEventListener('click', () => { if (!location.hash.startsWith('#/farmnet')) location.hash = '#/farmnet'; });
// the history of changes along the bottom of the screen; on a phone it has no room there: Dashboard › History
$('histBtn').addEventListener('click', () => {
  if (document.documentElement.dataset.size === 'phone') { location.hash = '#/dashboard/timeline'; return; }
  try { toggleStrip(); } catch (e) { console.warn('history strip', e); }
});

// Redraw only after the console really was offline (or showed a kept copy): one failed request
// that the first health check answered used to toast "Connected again" and redraw the page,
// losing its scroll and anything half typed on it (review 3 Oct 2026).
let wasOffline = !connection().online && connection().phase === 'offline';
onConnection(state => {
  paintConnection(state);
  if (state.phase === 'offline' || state.savedAt != null) wasOffline = true;
  if (state.online && wasOffline) {
    wasOffline = false;
    // Back: replace the copy on screen with the real thing, or finish a start
    // that the lost signal interrupted.
    toast('Connected again', 'ok');
    if (!booted) { if (getSession()) start(); }
    else { route(); warm(); }      // a saving cut short by the lost signal goes on where it stopped
  }
});

// Read every page's data ahead, once a day on this computer, so a page never
// opened today still opens when the signal drops. The same calls with the same
// arguments as the pages make, or the copy would sit under a different key.
// Drawers (a crop's or a procedure's detail) are read only when opened.
// How slowly, and when it gives way: offline-copies.js.
const warming = new Set();        // the units being saved now, or waiting to be
const warmTried = new Map();      // what this person was refused (offline-copies.js)
let warmNotBefore = 0;            // the database struggled: left alone until then
async function warm() {
  finishUpdate();      // the update is done once the page is open; the copies come quietly, minutes later
  // the farm box keeps only what Farm view and Irrigation read: no reading ahead there
  if (BOX || !farm || !connection().online || Date.now() < warmNotBefore) return;
  // a site: each unit's copies, the home unit first (0.7.158)
  const ids = unitsOf(farm).map(u => u.id).filter(i => !warming.has(i));
  if (!ids.length) return;
  ids.forEach(i => warming.add(i));
  const who = getSession()?.user?.id, same = () => getSession()?.user?.id === who;
  const money = mayMoney(), network = myRoles.some(r => r.role === 'franchisor_admin');   // of this farm: another may be open once the wait is over
  try {
    await new Promise(r => setTimeout(r, firstWait()));
    for (const id of ids) {
      if (!same()) return;      // signed out meanwhile: not for the next person
      if (await oneTab(() => warmOne(id, who, money, network)) === 'slow') { if (same()) warmNotBefore = Date.now() + AGAIN; return; }
    }
  } finally { if (same()) ids.forEach(i => warming.delete(i)); }
}
// what is due: a day later in a tab never closed, or what a lost signal or a slow database cut short. Nothing due: no request.
setInterval(() => { if (booted && getSession()) warm(); }, 3600e3);
async function warmOne(id, who, money, network) {
  const p = { p_farm: id };
  // the periods each page reads by default, from the pages' own modules (loaded here, after the first screen: E4)
  let calendarRange, defaultWeek, nextWeek, boardRange, basketArgs, yieldRange, hoursRange, harvestRange, holidayRange, moneyRange;
  try {
    [{ calendarRange }, { defaultWeek, nextWeek }, { boardRange }, { basketArgs }, { yieldRange }, { hoursRange }, { harvestRange },
      { holidayRange }, { moneyRange }] = await Promise.all([import('./dashboard.js'), import('./week.js'), import('./crops.js'),
      import('./baskets.js'), import('./yield.js'), import('./hours.js'), import('./harvest.js'), import('./farm.js'), import('./money.js')]);
  } catch { return 'stopped'; }   // a module that would not load (a release meanwhile): no reading ahead this time
  const calls = [
    ['dashboard', p], ['crop_calendar', { ...p, ...calendarRange() }],
    ['labour_week', { ...p, p_week: defaultWeek() }], ['labour_week', { ...p, p_week: nextWeek() }], ['crop_map', p],
    ['table_board', { ...p, ...boardRange() }], ['orders', { ...p, p_include_closed: false }], ['basket_plan', basketArgs(id)], ['connections', p], ['customers', { ...p, p_inactive: false }], ['yield_dashboard', { ...p, ...yieldRange() }], ['labour_hours', { ...p, ...hoursRange() }], ['forecast_review', p], ['field_corrections', { ...p, p_status: null }], ['to_decide', p],
    ['crop_library', p], ['procedures', p],
    ['maintenance', p], ['purchasing', p], ['seedling_orders', p], ['price_table', p], ['market_trends', p],
    ['issues', { ...p, p_include_closed: false }], ['task_feedback_list', { ...p, p_limit: 500 }], ['ipm', p], ['pest_catalog', {}], ['cases', { ...p, p_include_closed: false }], ['pest_overview', p], ['trap_map', p], ['zone_opinions', p], ['ipm_library', p],
    ['scouting_dates', { ...p, p_before: null, p_limit: 21 }], ['robot_scouting', { ...p, p_days: 90 }], ['pest_dot', p],
    ['harvest_overview', { ...p, ...harvestRange() }],
    ['farm_market', p], ['farm_holidays', { ...p, ...holidayRange() }],
  ];
  calls.push(['team_setup', p], ['people', p], ['family_tree', p]);   // Tasks › Team (its hours are read above)
  if (money) calls.push(['money', { ...p, ...moneyRange() }]);
  if (network) calls.push(['farm_network', {}]);
  return saveCopies(calls, { ask: rpcOnce, savedAt: copySavedAt, busy: apiBusy, tried: warmTried,
    alive: () => connection().online && getSession()?.user?.id === who });
}

// ── routing ────────────────────────────────────────────────────────────────
// #/section/tab. An old address is rewritten in place, so a bookmark or a
// link in an e-mail keeps working.
function currentRoute() {
  const parts = (location.hash || '#/dashboard').replace(/^#\/?/, '').split('/');
  // a third part is the page's own argument (Farm view, 8 Dec 2026): #/farm/devices/cameras/D1 opens camera D1, #/ipm/scouting/Z3 zone 3
  const rest = parts.slice(2).map(p => { try { return decodeURIComponent(p); } catch { return p; } }).join('/');
  // an old address opens where its page is now (moved.js)
  let { sec, tab, arg } = moved(parts[0] || 'dashboard', parts[1] || '', rest);
  if (!SECTIONS[sec]) { sec = 'dashboard'; tab = ''; }
  let tabs = tabsOf(sec);
  // a section none of whose tabs this person may open (Company for a farm's worker): the dashboard — the database
  // refuses them the roadmap and the reports anyway
  if (!tabs.length) { sec = 'dashboard'; tab = ''; tabs = tabsOf(sec); }
  const t = tabs.find(x => x[0] === tab) || tabs[0];
  return { sec, tab: t, arg: t[0] === tab ? arg : '' };
}

function paintTabs(sec, active) {
  const nav = $('secTabs');
  nav.textContent = '';
  const tabs = tabsOf(sec).filter(t => !tabHidden(t) || t[0] === active[0]);
  nav.hidden = false;      // one tab too: since 19 Nov 2026 the tab is the page's name (the pages have no title of their own)
  nav.setAttribute('aria-label', SECTIONS[sec].title);
  tabs.forEach(([key, label]) => {
    const a = el('a', null, label);
    a.href = `#/${sec}/${key}`;
    if (key === active[0]) a.setAttribute('aria-current', 'page');
    nav.append(a);
  });
  nav.append(tabList(sec, tabs, active[0]));   // on a phone, instead of the row
}

// what the menu reads for itself, once the page on screen has asked for its own and been answered: 0.4 s with nothing on its way,
// 5 s at most (a FarmNet page never stops asking). `now`: at once. One wait at a time: the last page opened counts
let menuTurn = 0;
async function afterPage(now) {
  const turn = ++menuTurn, end = Date.now() + 5000;
  for (let quiet = 0; !now && quiet < 2 && Date.now() < end;) {
    await new Promise(r => setTimeout(r, 200));
    if (turn !== menuTurn) return;
    quiet = apiBusy() ? 0 : quiet + 1;
  }
  paintPestDot(); paintRailNumbers();
}
// the side menu's dot on Pest & diseases (0099): the worst open case or trap on the farm. Asked at every page until 26 Dec 2026; now when
// the farm changed, something was changed (here or on another device), or two minutes have passed
let dotSeen = { id: null, at: 0, mark: -1 };
async function paintPestDot() {
  const a = document.querySelector('.rail a[data-route="ipm"]');
  if (!a || !farm) return;
  // a site: the worst of its units (0.7.158)
  const rank = { red: 3, orange: 2, green: 1 };
  const asked = farm;
  if (dotSeen.id === farm.id && dotSeen.mark === changeMark() && Date.now() - dotSeen.at < 120000) return;
  dotSeen = { id: farm.id, at: Date.now(), mark: changeMark() };
  const ds = await Promise.all(unitsOf(farm).map(u => rpc('pest_dot', { p_farm: u.id }).catch(() => { dotSeen.at = 0; return undefined; })));   // not read: asked again at the next page
  if (farm !== asked) return;              // switched FarmBox meanwhile: that farm's dot is not this one's
  if (BOX || kioskOn()) {                  // the farm box and the entrance screen have no numbers: the dot, as before
    const d = ds.reduce((a, x) => (rank[x] || 0) > (rank[a] || 0) ? x : a, null);
    a.querySelector('.rail-dot')?.remove();
    if (d) {
      const s = el('span', 'rail-dot ' + d);
      s.title = { red: 'A severe case, or a trap over the limit', orange: 'A case open, or a trap on watch', green: 'Improving, or resolved recently' }[d];
      a.append(s);
    }
    return;
  }
  a.querySelector('.rail-dot')?.remove();
  const rows = await readPests(asked, ds);
  if (farm !== asked) return;
  if (!rows.length || rows.some(s => s.whole === false)) dotSeen.at -= 90000;       // a unit not read: asked again after half a minute
  setSignals(asked.id, rows);
}

// Numbers on the rail (D2, 18 Dec 2026): overdue tasks on Tasks, orders to approve on Office, batches to review on Grow, FarmNet's alarms now
// on FarmNet, and since 29 Dec 2026 cases and traps on Scouting. What they count is read by today.js (readSignals, readPests) when the farm
// changes and at most every two minutes; menu-alerts.js draws them, less what the person checked or silenced (the bell). Never on the farm box or a
// kiosk screen. A read that fails leaves the number as it was. RLS decides what each number counts.
let railNums = { id: null, at: 0 };
async function paintRailNumbers(max = 120000) {
  $('bellBtn').hidden = BOX || kioskOn();
  if (BOX || kioskOn() || !booted || !farm || !connection().online) { if (BOX || kioskOn()) forgetSignals(); return; }
  const f = farm;
  if (railNums.id === f.id && Date.now() - railNums.at < max) return;
  if (railNums.id !== f.id) setSignals(f.id, null);       // another FarmBox: its numbers, not these
  railNums = { id: f.id, at: Date.now() };
  let rows;
  try { rows = await readSignals(f); } catch { railNums.at = 0; return; }
  if (farm === f) setSignals(f.id, rows);                 // not switched meanwhile
}

// Refill mode (19 Dec 2026): while the stock tanks of a unit are being refilled, every page says so, to everyone of the farm.
// Read when the farm changes, when somebody changed something (live.js), and every two minutes; FarmNet itself only while one is open
// (farmnet/refill.js is loaded only then)
let refillSeen = { id: null, at: 0 }, refillTurn = 0, refillShown = new Map();   // the last answer of each unit
async function paintRefill(now = false) {
  const bar = $('refillBar'), f = farm;
  if (!booted || !f) { bar.hidden = true; return; }
  if (!connection().online || (!now && refillSeen.id === f.id && Date.now() - refillSeen.at < 115000)) return;
  if (refillSeen.id !== f.id) bar.hidden = true;
  refillSeen = { id: f.id, at: Date.now() };
  const turn = ++refillTurn;                       // a slow older look never paints over a newer one
  const got = await Promise.all(unitsOf(f).map(async u => {
    try {
      const open = refillsOf(await refillRows(n => rpc('farmnet_commands', { p_farm: u.id, p_limit: n }, { quiet: true }), Date.now(), u.id));
      return open.length ? await (await import('./farmnet/refill.js')).refillWatch(u, open, now) : [];
    } catch { return null; }
  }));
  if (farm !== f || turn !== refillTurn) return;
  if (got.some(x => !x)) refillSeen.at = 0;        // a unit not read keeps what was last known of it, and is asked again
  refillShown = new Map(unitsOf(f).map((u, i) => [u.id, got[i] || refillShown.get(u.id) || []]));
  const all = [...refillShown.values()].flat();
  if (all.length) (await import('./farmnet/refill.js')).paintRefillBar(bar, all); else { bar.hidden = true; bar.textContent = ''; }
}
addEventListener('fbc:refill', () => paintRefill(true));
let refillMoved = null;
addEventListener('fbc:moved', () => { clearTimeout(refillMoved); refillMoved = setTimeout(() => { if (!document.hidden) paintRefill(Date.now() - refillSeen.at > 15000); }, 2000); });
setInterval(() => { if (!document.hidden) paintRefill(); }, 120000);

async function route() {
  setFarmTz(farm?.timezone);                 // every page's "today" is the farm's (ui.js farmToday)
  // the site's live channel, on every page (review 13 Oct 2026): it used to open only once the Tasks board had been
  // drawn, so a change made on Team or the Crop planner before that told no phone, and after a switch of FarmBox the
  // console went on speaking on the channel of the site it had left
  liveOpen(booted && farm ? farm.id : null);
  // beside the page, after it (26 Dec 2026): the menu's dot and numbers wait until the page has its own answers. The Dashboard reads the
  // same two lists as the numbers: asked together they are asked once
  afterPage(currentRoute().sec === 'dashboard');
  paintRefill();
  const { sec, tab, arg } = currentRoute();
  routeArg = arg;
  const wanted = `#/${sec}/${tab[0]}${arg ? '/' + arg.split('/').map(encodeURIComponent).join('/') : ''}`;
  if (location.hash !== wanted) { history.replaceState(null, '', wanted); }
  document.querySelectorAll('.rail a').forEach(a =>
    a.dataset.route === sec ? a.setAttribute('aria-current', 'page')
                            : a.removeAttribute('aria-current'));
  const title = SECTIONS[sec].title;
  document.title = `${tab[1] === title ? title : tab[1] + ' · ' + title} · Naked Heart`;
  paintTabs(sec, tab);
  if (sec === 'ipm' && booted) readRobots();
  paintUnitPick(farm?.site ? pageKind(sec, tab, arg) : null, sec);
  // the chip of a tab of chips counts as the page (the history strip's "This page", the assistant's place)
  const aiKey = `${sec}/${tab[0]}${tab[2]?.parts ? '/' + chipOf(tab[2].parts, arg)[0] : ''}|${farm?.id || ''}|${farm?.site ? JSON.stringify(unitState(farm, sec)) : ''}`;
  if (booted && aiKey !== lastAiKey) { lastAiKey = aiKey; assistantRouteChanged(); try { stripRouteChanged(); } catch (e) { console.warn('history strip', e); } }   // the history strip under it (0.22.00): it never costs the page

  newPage();
  const page = $('page');
  if (!booted) {
    if (startError) showStartError();
    else { page.textContent = ''; page.append(bootBar || loading('Starting…', 5)); }
    return;
  }
  if (!farm) {
    page.textContent = '';
    const e = el('div', 'empty');
    e.append(el('h3', null, 'No unit yet'));
    e.append(el('p', null,
      'Your account can sign in but is not attached to a unit. ' +
      'Ask an admin to add you, or add one from All units.'));
    page.append(e);
    return;
  }
  // Farm setup: whether Heat map, Crop growth and FarmNet & sensors have anything yet (A5), asked once in ten minutes;
  // no answer in 4 s: drawn with them, as before
  if (sec === 'farm' && !seenFresh()) {
    const h = location.hash;
    page.replaceChildren(loading('Opening Farm setup…'));
    await Promise.race([readSeen(), new Promise(r => setTimeout(r, 4000))]);
    if (location.hash !== h) return;                                   // another page meanwhile: its own route() draws it
    if (!tabsOf(sec).some(x => x[0] === tab[0])) return route();      // a tab with nothing yet: the section's first
    paintTabs(sec, tab);
  }
  // a fresh box for every visit (0.7.162): an answer still on its way for the page just left finds its box
  // detached and draws nothing — #page itself stays connected, so it used to paint over the new page
  const view = el('div', 'page-view');
  page.replaceChildren(view);
  try {
    const key = `${sec}/${tab[0]}`;
    // a tab of chips draws its units itself, chip by chip
    if (farm.site && !tab[2]?.parts && PAGE_KIND[key]) await renderUnits(view, farm, key, tab, PAGE_KIND[key]);
    else await tab[2](view, farm, { switchFarm, reloadFarms: loadFarms, site: farm.site ? farm : null, arg: routeArg });
  } catch (err) {
    if (!view.isConnected) return;         // a page already left: its error is not this page's
    view.replaceChildren(err instanceof PageLoadError ? updateOffer(err) : el('div', 'note bad', err.message));
  }
}

window.addEventListener('hashchange', route);

// what the assistant is told about the screen (19 Nov 2026): the page and, on a site, the units switched on
function aiWhere() {
  const { sec, tab, arg } = currentRoute();
  const chip = tab[2]?.parts ? chipOf(tab[2].parts, arg)[1] : null;
  const page = (tab[1] === SECTIONS[sec].title ? tab[1] : `${SECTIONS[sec].title} › ${tab[1]}`) + (chip ? ` › ${chip}` : '');
  let units = null, unitIds = null, allUnitIds = null;
  if (farm?.site) {
    const kind = pageKind(sec, tab, arg), st = unitState(farm, sec);
    const on = kind === 'work' ? [st.focus] : kind ? st.sel : farm.units.map(u => u.id);
    const shown = farm.units.filter(u => on.includes(u.id));
    units = shown.map(u => u.name);
    unitIds = shown.map(u => u.id);   // what the assistant READS: the units on screen (it used to read only the site's first unit, FarmLab)
    allUnitIds = farm.units.map(u => u.id);
  }
  return { page, units, unitIds, allUnitIds };
}

// Say so when a newer console is deployed: an installed tab can sit on an old
// copy of itself for days otherwise.
watchForUpdates();

// the assistant (0.7.122): a band on top since 19 Nov 2026 (a side panel before), one conversation per FarmBox; a change it proposes
// runs only when the person presses Do it, and then the page on screen is drawn again
initAssistant({ farm: () => farm, refresh: () => route(), user: () => myUserId, where: aiWhere });
// the history strip just under the assistant (0.22.00, owner 21 Nov 2026): the operation log as a CAD feature timeline
try { initStrip({ farm: () => farm, user: () => myUserId, where: aiWhere }); } catch (e) { console.warn('history strip', e); }
// search and jump (Ctrl+K), keyboard shortcuts and alerts on this device (D3, D4, D8, 18 Dec 2026): the sections are read at
// run time, so a section hidden from this person (its rail icon hidden, or no tab they may open) is not offered
const shownOrder = () => [...document.querySelectorAll('.rail a[data-route]')].map(a => a.dataset.route);      // the menu's order
const shownSections = () => shownOrder()
  .filter(k => { const a = document.querySelector(`.rail a[data-route="${k}"]`); return a && !a.hidden && tabsOf(k).length; })
  .map(k => [k, SECTIONS[k].title, tabsOf(k).filter(t => !tabHidden(t)).map(t => [t[0], t[1]])]);
// with a unit (an alert is one unit's): the page opens on that unit, not on the one chosen last — a page shows one at a time (29 Dec 2026)
const goRoute = (r, unitId) => {
  const u = farm?.site && unitId ? farm.units.find(x => x.id === unitId) : null;
  if (u) {
    const own = OWN_FOCUS[r.split('/')[0]], { sel } = unitState(farm);
    if (own) pref.set(own, u.id);
    else keepUnitState(farm, { sel: sel.includes(u.id) ? sel : [u.id], focus: u.id });
  }
  if (location.hash === '#/' + r) { if (u) route(); } else location.hash = '#/' + r;
};
installMenuAlerts({
  button: $('bellBtn'), go: goRoute, order: sec => shownOrder().indexOf(sec), icon: sec => document.querySelector(`.rail a[data-route="${sec}"]`)?.dataset.icon || 'alert',
  read: () => { if (Date.now() - railNums.at > 20000) dotSeen.at = 0; paintPestDot(); paintRailNumbers(20000); },
});
try {
  const jump = installJump({ sections: shownSections, go: goRoute, farm: () => farm, mount: document.querySelector('.rail-foot') });
  installShortcuts({ sections: shownSections, go: goRoute, openJump: jump.open });
  installNotify({ farm: () => farm, go: goRoute, units: f => unitsOf(f) });
} catch (e) { console.warn('jump, shortcuts, alerts', e); }
try { installUndo({ farm: () => farm, user: () => myUserId, refresh: () => { if (farm) route(); } }); } catch (e) { console.warn('undo', e); }

// ── boot ───────────────────────────────────────────────────────────────────
let booted = false;
// The start-up, step by step (0.7.105): signing in, the FarmBoxes, the role, then the
// page, which carries on with its own bar while it reads.
let bootBar = null;
// one start at a time: the 4 s retry, a reconnect and Try again could each run one
let starting = null;
function start() {
  starting ||= startOnce().finally(() => { starting = null; });
  return starting;
}
// E4: the start page's module is asked as soon as the console starts, beside the reads of who you are, instead of once
// they are done. The address it will open is worked out as route() will (no gates yet: a tab this person may not open
// only costs its download).
function preloadStartPage() {
  try {
    const h = location.hash || '#/' + (BOX ? 'dashboard/overview' : startPage() === 'dashboard' ? 'dashboard/overview' : startPage());
    const parts = h.replace(/^#\/?/, '').split('/');
    const { sec, tab } = moved(parts[0] || 'dashboard', parts[1] || '', '');
    const tabs = SECTIONS[sec]?.tabs || SECTIONS.dashboard.tabs;
    const t = tabs.find(x => x[0] === tab) || tabs[0];
    t[2]?.load?.().catch(() => { /* drawn later, where a failure says so */ });
  } catch { /* only a head start */ }
}
async function startOnce() {
  preloadStartPage();
  $('signin').hidden = true;
  $('shell').hidden = false;
  bootBar = loading('Signing in…', 8);
  $('page').textContent = '';
  $('page').append(bootBar);
  try {
    const user = await me();
    bootBar.set(25, 'Reading who you are…');
    myUserId = user.id;
    myUser = user;
    const name = user.user_metadata?.name || user.user_metadata?.full_name ||
      (user.email || '').split('@')[0].replace(/^./, c => c.toUpperCase());
    $('whoName').textContent = name;
    $('who').textContent = user.email || '';
    // Everything below needs only who you are, so it is asked at once (21 Nov 2026; one after the other it was six
    // round trips to Frankfurt before the page): your worker row, everyone's pictures, the systems and families, the
    // FarmBoxes, your roles. The face waits for the first two, the role pill for the FarmBoxes (it names the farm).
    bootBar.set(40, 'Reading the systems, task families and your units…');
    // The same face here as on People and the plan: those key on the worker
    // row, so find the signed-in person's. A franchisor admin has none and
    // keeps a face of their own.
    const worker = select('worker', `select=id&user_id=eq.${user.id}&active=is.true&limit=1`)
      .then(mine => { myWorkerId = mine[0]?.id ?? null; }, () => { myWorkerId = null; });
    // everyone's own picture, for every avatar on every page (ui.js setPhotos)
    // … and their colour when they have none: the place at their site (FarmBox 0220); a database before it has no such column
    const photos = select('worker', 'select=id,photo_url,colour_place&order=created_at.asc,id.asc').then(setPhotos)
      .catch(() => select('worker', 'select=id,photo_url&order=created_at.asc,id.asc').then(setPhotos).catch(() => { /* demo faces */ }));
    // Available systems and media, before any page draws a system or a medium
    const lists = Promise.all([loadCatalog().catch(e => console.warn('catalogue', e)), loadFamilies().catch(e => console.warn('families', e))]);
    const roles = readMyRoles();
    roles.catch(() => { /* paintMyRole handles it; this only keeps a start that fails first from an unhandled rejection */ });
    // the others never fail; a failed FarmBox list fails the start as before, once the rest has settled
    const farmList = loadFarms();
    await Promise.all([worker, photos, lists, farmList.catch(() => {})]);
    await farmList;
    $('meAvatar').textContent = '';
    $('meAvatar').append(avatar({ worker_id: myWorkerId, id: user.id, name }));
    const tv = document.getElementById('topVersion');
    if (tv) tv.textContent = 'v' + VERSION;
    bootBar.set(70, 'Checking your role…');
    await paintMyRole(roles);
    bootBar.set(85, 'Opening the page…');
    // replaceState, not location.hash: that queued a hashchange and drew the start page twice
    if (!location.hash) history.replaceState(null, '', '#/' + (BOX ? 'dashboard/overview' : startPage() === 'dashboard' ? 'dashboard/overview' : startPage()));   // no start page chosen: Farm view, as before Today
    boxStrip();
    booted = true;
    assistantReady();       // this person's height of the band on this screen, and their conversation
    bootBar = null;
    await route();
    warm();
    setTimeout(() => pruneData(), 60_000);   // old offline copies out, once the page is open
  } catch (err) {
    // The server answering "no" about who you are is a dead session: expired or
    // revoked (401), or the account itself deleted (403, "user from sub claim
    // does not exist"). Either way the console must go back to the sign-in
    // form, not sit in an empty shell with a red toast.
    // A request that never reached the server is a lost signal, not a dead
    // session, and must not throw away a good one.
    // …and only those two: a 400, 404 or 409 from one of the reads above is a fault to show, not a session to throw
    // away (review 13 Oct 2026). A refresh the server refused arrives here as a 401 (api.js doRefresh).
    if (err.status === 401 || err.status === 403) {
      endSession(err.status === 403
        ? 'That account no longer exists. Sign in again.'
        : 'Your session has ended. Sign in again.');
    } else {
      // not a verdict on the session: say what failed, on the page, and try once more by itself
      console.error('start failed', err);
      startError = err.message || String(err);
      const retry = !startRetried;
      startRetried = true;
      showStartError(retry);
      if (retry) setTimeout(() => { if (!booted) start(); }, 4000);
    }
  }
}

// The console could not start (0.7.102): instead of an empty shell that later reads
// "No FarmBox yet", the page says what failed and offers to try again.
let startError = null, startRetried = false;
function showStartError(retrying = false) {
  const page = $('page');
  page.textContent = '';
  const e = el('div', 'empty');
  e.append(el('h3', null, 'The console could not start'));
  e.append(el('p', null, startError || 'Unknown error.'));
  if (retrying) e.append(el('p', 'hint', 'It will try again by itself in a few seconds.'));
  const again = el('button', 'btn btn-primary', 'Try again');
  again.onclick = () => { startError = null; start(); };
  e.append(again);
  page.append(e);
}

if (getSession()) start(); else showSignin();
