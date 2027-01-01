// Naked Heart (was Naked Console, FarmBox Console) — service worker.
//
// Network first, cache second, deliberately. The phone app was bitten once by a
// cache-first worker that kept serving a shipped-and-fixed bug for days
// (Ugly200), and this console changes every week. So a person online always
// gets what was last deployed, and the cache exists for the walk between the
// office and the container where the signal drops.
//
// Bump CACHE when the shell changes; the old one is deleted on activate.
// TAG is the ?v= index.html puts on styles.css and app.js: the two must match
// (the precached URL is the requested URL), so bump both together.
const TAG = '20270101e';
const CACHE = 'farmbox-console-' + TAG;

const SHELL = [
  './',
  './index.html',
  './styles.css?v=' + TAG,
  './manifest.json',
  './js/app.js?v=' + TAG,
  // every module, though since E4 (17 Dec 2026) the pages load on their first visit: offline (the farm box, the wall)
  // a page never opened online must still open, and one missing leaves a blank view
  './js/aicost.js',
  './js/api.js',
  './js/assistant.js',
  './js/ai-build.js',
  './js/ai-build-ui.js',
  './js/report-capture.js',
  './js/report-rules.js',
  './js/report-ui.js',
  './js/dev-reports.js',
  './js/assistant-shape.js',
  './js/assistant-settings.js',
  './js/assistant-voice.js',
  './js/assistant-local.js',
  './js/assistant-local-worker.js',
  './js/baskets.js',
  './js/cases.js',
  './js/cameras.js',
  './js/catalog.js',
  './js/connect.js',
  './js/farmnet.js',
  './js/farmnet3d.js',
  './js/farm-time.js',
  './js/crop-edit.js',
  './js/cropdb.js',
  './js/crops.js',
  './js/customers.js',
  './js/dashboard.js',
  './js/families.js',
  './js/farm.js',
  './js/feedback.js',
  './js/forecast.js',
  './js/gallery.js',
  './js/greenhouse.js',
  './js/harvest.js',
  './js/farmlog.js',
  './js/farmlog-forms.js',
  './js/farmlog-paste.js',
  './js/bay.js',
  './js/bay-chart.js',
  './js/bay-link.js',
  './js/scouting/opinion-view.js',
  './js/hours.js',
  './js/ipm.js',
  './js/issues.js',
  './js/kinds.js',
  './js/labels.js',
  './js/live.js',
  './js/maintenance.js',
  './js/money.js',
  './js/network.js',
  './js/roadmap.js',
  './js/presentations.js',
  './js/slideplayer.js',
  './js/orders.js',
  './js/people.js',
  './js/team.js',
  './js/team-ai.js',
  './js/team-ai-permissions.js',
  './js/operations.js',
  './js/op-actions.js',
  './js/op-glyphs.js',
  './js/op-history.js',
  './js/op-strip.js',
  './js/prices.js',
  './js/procedure-edit.js',
  './js/procedures.js',
  './js/product.js',
  './js/purchasing.js',
  './js/moved.js',
  './js/ai-place.js',
  './js/jump.js',
  './js/shortcuts.js',
  './js/notify.js',
  './js/menu-alerts.js',
  './js/print.js',
  './js/export.js',
  './js/period.js',
  './js/undo.js',
  './js/registry.js',
  './js/registry-catalogue.js',
  './js/robot.js',
  './js/robotdoor.js',
  './js/robotmap.js',
  './js/robotmap/draw.js',
  './js/robotmap/files.js',
  './js/robotmap/geo.js', './js/robotmap/onplan.js', './js/robotmap/clean.js',
  './js/robotmap/place.js',
  './js/robotmap/plants.js',
  './js/unfiled.js',
  './js/scouting.js',
  './js/settings.js',
  './js/screen.js',
  './js/narrow.js',
  './js/kiosk.js',
  './js/sump.js',
  './js/today.js',
  './js/trapmap.js',
  './js/treatments.js',
  './js/ui.js',
  './js/update.js',
  './js/validation.js',
  './js/viewer.js',
  './js/weather.js',
  './js/week.js',
  './js/yield.js',
  // the parts of the split pages (16 Nov 2026): each page's entry module imports them
  './js/farmnet/commands.js',
  './js/farmnet/irrigation.js',
  './js/farmnet/light.js',
  './js/farmnet/overview.js',
  './js/farmnet/recipes.js',
  './js/farmnet/refill-state.js',
  './js/farmnet/refill.js',
  './js/farmnet/programs.js',
  './js/farmnet/irrigation-actions.js',
  './js/farmnet/bays.js',
  './js/farmnet/irrigation-day.js',
  './js/farmnet/irrigation-records.js',
  './js/farmnet/irrigation-schedule.js',
  './js/farmnet/sensors.js', './js/farmnet/explorer.js', './js/farmnet/explorer-data.js',
  './js/farmnet/shell.js',
  './js/farmnet/valves.js',
  './js/farmview/index.js',
  './js/farmview/data.js',
  './js/farmview/outage.js',
  './js/offline-copies.js',
  './js/farmview/plan2d.js',
  './js/farmview/blocks.js', './js/farmview/side.js',
  './js/farmview/climate.js',
  './js/farmview/camstrip.js',
  './js/farmview/plan3d.js',
  './js/farmview/device.js',
  './js/farmview/wind.js',
  './js/farmview/params.js',
  './js/farmview/windmath.js',
  './js/farmview/robothere.js', './js/farmview/robotlayer.js',
  './js/farmview/roofwind.js',
  './js/farmview/roofwindmath.js',
  './js/farmview/liftpage.js',
  './js/farmview/shadepage.js', './js/farmview/switchpage.js',
  './js/farmview/modepage.js',
  './js/farmview/ventmode.js',
  './js/stormcode.js',
  './js/farmview/windsim/farmnet.js',
  './js/farmview/windsim/presets.js',
  './js/farmview/windsim/evaluate.js',
  './js/farmview/ventplan.js',
  './js/farmview/ventedit.js',
  './js/site/fb1.js',
  './js/site/fl.js',
  './js/camerapage.js',
  './js/farmnet/suncycle.js',
  './js/farmnet/mixing.js',
  './js/farmnet/cleaning.js',
  './js/farmnet/cleaning-plan.js',
  './js/farmnet/windows-plan.js',
  './js/planner/board.js',
  './js/planner/index.js',
  './js/planner/panel.js',
  './js/planner/state.js',
  './js/planner/types.js',
  './js/planner/phases.js',
  './js/planner/sheets.js',
  './js/planner/sheets-read.js',
  './js/planner/photos.js',
  './js/planner/photos-read.js',
  './js/product/editor.js',
  './js/product/effects.js',
  './js/product/facts.js',
  './js/product/fields.js',
  './js/product/history.js',
  './js/product/log.js',
  './js/product/new.js',
  './js/product/photos.js',
  './js/product/review.js',
  './js/product/stock.js',
  './js/scouting/cards.js',
  './js/scouting/curves.js',
  './js/scouting/day.js',
  './js/scouting/extras.js',
  './js/scouting/feed.js',
  './js/scouting/found.js',
  './js/scouting/health.js',
  './js/scouting/index.js',
  './js/scouting/opinion.js',
  './js/scouting/paint.js',
  './js/scouting/removed.js',
  './js/scouting/state.js',
  './js/scouting/thumbs.js',
  './js/scouting/zones.js',
  './js/scouting/zapi.js',
  './js/team/index.js',
  './js/team/jobs.js',
  './js/team/plan.js',
  './js/team/priority.js',
  './js/team/screens.js',
  './js/team/state.js',
  './js/team/table.js',
  './js/viewer/notes.js',
  './js/viewer/opinions.js',
  './js/viewer/parts.js',
  './js/week/actions.js',
  './js/week/chip.js',
  './js/week/data.js',
  './js/week/index.js',
  './js/week/paint.js',
  './js/week/people.js',
  './js/week/plan.js',
  './js/week/state.js',
  './js/week/task.js',
  './js/week/toolbar.js',
  './js/week/views.js',
  './scale-card.html',
  './version.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './fonts/InterVariable.woff2',   // Inter, from the console itself (E3): offline too
];

self.addEventListener('install', e => {
  // One file at a time, not addAll: addAll fails whole if any one URL 404s and
  // would leave no cache at all. And each is fetched with cache: 'reload', so
  // installing a new worker cannot fill its fresh cache from the browser's
  // stale one.
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(SHELL.map(u =>
      fetch(u, { cache: 'reload' })
        .then(r => (r.ok ? c.put(u, r) : null))
        .catch(() => null))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    // only this worker's own old shells: fbc-data is what the page kept for
    // reading offline (api.js) and outlives a new version of the console
    .then(keys => Promise.all(keys
      .filter(k => k.startsWith('farmbox-console-') && k !== CACHE)
      .map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                 // never cache a write
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;  // Supabase answers for itself

  // no-cache, not the browser's default, and for the page itself as much as
  // for its parts. Only app.js and styles.css carry a ?v=, so a static host's
  // caching can pair a fresh script with an hour-old module — or, worse, serve
  // yesterday's index.html against today's app.js, which is a rail that says
  // one thing and a page that does another. Revalidating costs a 304 and makes
  // "deployed" mean "loaded".
  e.respondWith(
    fetch(req.url, { cache: 'no-cache' })
      .then(res => {
        // a URL with a query other than ?v= (version.json?t=…, update.js?probe=…, ?updated=…) is
        // asked once and never again: keeping each would grow the cache by an entry a minute
        if (res && res.ok && (!url.search || /^\?v=[^&]*$/.test(url.search))) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        // offline: the exact URL, then the same file under a different ?v=,
        // then the shell for a navigation
        const hit = await caches.match(req) || await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === 'navigate') {
          const shell = await caches.match('./index.html', { ignoreSearch: true });
          if (shell) return shell;
        }
        return new Response('Offline, and this page was never cached.', {
          status: 503, headers: { 'Content-Type': 'text/plain' } });
      })
  );
});
