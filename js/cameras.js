// Cameras (0.7.230, owner 5 Oct 2026: "connect the Reolink Duo 3 to Naked Heart"). The camera stays on the farm's
// own network: go2rtc on the always-on farm PC turns its RTSP into a browser stream, and a Cloudflare Tunnel publishes
// only the player at cam.nkd.farm. This console never holds a camera password or address, only that public name.
// Setup: ..\Vision\docs\camera\README.md.
//
// A tile two wide in the dashboard's grid, playing as soon as the overview opens (0.7.231, owner: "put it here,
// already open, at the top" — the gap the second row of tiles leaves). The farm is on 5G, so the stream is dropped
// whenever the tab is hidden and picked up again when it is seen; leaving the overview drops it too. With both
// units on screen only the first tile plays, the other waits for Watch. ⤢ opens the player in its own tab
// (left, by the name: the player's own MSE/HLS label sits top right).
//
// The Naked Heart sign-in opens the camera (0.7.234, owner 10 Oct 2026: "to have acces to the app we have a password
// anyway"; who may watch: "every one in naked heart"). The player sat behind a Cloudflare Access e-mail login of its
// own, and that login page refuses to be shown inside another page: the tile stayed black on every computer that had
// not opened ⤢ and signed in there first. Now the tile asks the platform for a pass (edge function camera-pass) and
// hands it to the gate in front of the camera (cam-gate.js, beside the setup), which keeps it as a cookie for the
// player. Nothing of the pass is kept here. When either step fails the player is asked for all the same: the gate
// then says what is wrong in the tile itself.
//
// Cameras are rows (migration 0309, 18 Dec 2026; docs/plan-farm-box-cameras-2026-12-18.md step 2): a fixed camera is a
// `device` of kind camera — its code is its place on the site plan (D1, L1), config.stream its go2rtc name. The list
// that was here (duo3, fb1-d1) is gone: cameraRows() reads farm_cameras for the farms on screen, and the site files keep
// only the drawing (position, aim, field of view), matched by code. A camera added or assigned in Farm setup › Devices
// › Cameras plays with no release.
import { el } from './ui.js';
import { fn, rpc, cachedRpc, BOX } from './api.js';

const CAM = 'https://cam.nkd.farm';

export const player = c => `${CAM}/stream.html?src=${encodeURIComponent(c.src)}&mode=mse,hls`;

// The cameras of some farms (their ids): { may_assign: { farmId: bool }, cameras: [...], found: [...] }; each camera
// also as `src` (its stream), the name the player and the pages use. One answer a minute per set of farms; asked again
// after an assignment (forgetCameras). On the farm box there is no live camera (offline plan step 4): nothing is asked.
const rows = new Map();   // key → { at, q }
const keyOf = ids => [...new Set(ids.filter(Boolean))].sort().join(',');
// src: the stream, only while a farm box reports it live (`playable`): the box is the one relay since the Ridder PC's was
// taken off (18 Dec 2026), and a stream nobody serves would be a black player
// — checked again here, so that a kept copy of hours ago never starts a player (verifier, 18 Dec 2026)
const fresh15 = c => c.playable && c.seen?.state === 'live' && Date.now() - Date.parse(c.seen.checked_at) < 15 * 60000;
const shape = d => ({ ...d, cameras: (d?.cameras || []).map(c => ({ ...c, src: fresh15(c) ? c.stream || null : null })), found: d?.found || [] });
export function cameraRows(farmIds, { fresh = false } = {}) {
  const key = keyOf(farmIds || []);
  if (!key || BOX) return Promise.resolve(shape({}));
  const hit = rows.get(key);
  if (!fresh && hit && Date.now() - hit.at < 60000) return hit.q;
  const q = rpc('farm_cameras', { p_farms: key.split(',') }).then(shape)
    .catch(async e => { rows.delete(key); const kept = await cachedRpc('farm_cameras', { p_farms: key.split(',') }); if (kept) return shape(kept); throw e; });
  rows.set(key, { at: Date.now(), q });
  return q;
}
// the copy kept from last time, if any, for a page that draws at once
export async function keptCameraRows(farmIds) {
  const key = keyOf(farmIds || []);
  if (!key || BOX) return null;
  const kept = await cachedRpc('farm_cameras', { p_farms: key.split(',') });
  return kept ? shape(kept) : null;
}
export function forgetCameras() { rows.clear(); }
// a tile that plays, or has claimed the stream while its pass is on its way (tiles now come together, from the rows)
const playing = () => document.querySelector('.cam-tile iframe, .cam-tile[data-claimed]');

// One pass a visit, asked again when half its life is gone; several tiles share the one request.
// holder: which person's pass it is — a pass asked for before a sign-out does not count for the next person
let passUntil = 0, asking = null, holder = 0;
export function door() {
  if (Date.now() < passUntil) return Promise.resolve();
  if (asking) return asking;
  const mine = holder;
  const q = (async () => {
    const p = await fn('camera-pass', null, { quiet: true });   // asks, changes nothing: not a write (api.js)
    const r = await fetch(CAM + '/pass', { method: 'POST', credentials: 'include', headers: { Authorization: 'Bearer ' + p.pass } });
    if (r.ok && mine === holder) passUntil = Date.now() + (p.expires_in || 0) * 500;
  })().catch(() => { /* offline, no camera for this account, the gate not answering: the player says so */ })
      .finally(() => { if (asking === q) asking = null; });
  asking = q;
  return q;
}
// the session ended (app.js endSession, review 16 Nov 2026): the next person asks for a pass of their own. The gate's
// cookie on cam.nkd.farm stays until it expires; this tab no longer counts on it.
export function forgetPass() { passUntil = 0; asking = null; holder++; forgetCameras(); }

// the unit's cameras that have a stream, as tiles; drawn when the rows come (a holder that takes no room of its own)
export function cameraTiles(farm) {
  if (!farm?.id || BOX) return [];
  const holder = el('div', 'cam-tiles');
  holder.style.display = 'contents';
  cameraRows([farm.id]).then(d => {
    if (!holder.isConnected && !holder.parentNode) return;
    holder.replaceChildren(...d.cameras.filter(c => c.src && c.farm_id === farm.id).map(tile));
  }).catch(() => { /* offline or refused: no camera tile, as when the farm has none */ });
  return [holder];
}

function tile(c) {
  const t = el('div', 'tile cam-tile');
  const screen = el('div', 'cam-screen');
  const bar = el('div', 'cam-bar');
  bar.append(el('span', 'cam-name', `${c.name || c.code} · live`));
  const watch = el('button', 'cam-btn', 'Watch');
  watch.type = 'button';
  const tab = el('a', 'cam-btn', '⤢');
  tab.href = player(c); tab.target = '_blank'; tab.rel = 'noopener';
  tab.title = 'Open in its own tab';
  bar.append(watch, tab);
  t.append(screen, bar);

  let wanted = false, turn = 0;
  const start = async () => {
    if (screen.firstChild) return;
    const mine = ++turn;
    await door();
    // hidden, left or started again while the pass was on its way
    if (mine !== turn || screen.firstChild || !t.isConnected || document.hidden) return;
    const f = el('iframe');
    f.src = player(c); f.title = `${c.name || c.code} live`; f.allow = 'autoplay; fullscreen';
    screen.append(f); watch.hidden = true;
  };
  const stop = () => { turn++; screen.textContent = ''; watch.hidden = false; };
  watch.onclick = () => { wanted = true; start(); };

  const seen = () => {
    if (!t.isConnected) { document.removeEventListener('visibilitychange', seen); window.removeEventListener('hashchange', left); return; }
    if (document.hidden) stop(); else if (wanted) start();
  };
  // the page left: let go of the tile now, not when the window is next hidden (it held its whole page, stress test 22 Dec 2026)
  const left = () => setTimeout(() => { if (!t.isConnected) seen(); }, 0);
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('hashchange', left);
  // once in the page: play, unless another camera tile already does (both units on screen)
  requestAnimationFrame(() => {
    if (!t.isConnected || playing()) return;
    wanted = true; t.dataset.claimed = '1';
    if (!document.hidden) start();
  });
  return t;
}
