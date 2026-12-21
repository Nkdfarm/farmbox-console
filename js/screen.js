// The screen Naked Heart runs on (owner, 13 Dec 2026; plan docs/plan-responsive-kiosk-2026-12-13.md): one layout in
// five sizes, picked from the viewport's width AND height — no separate mobile version.
//   phone    under 600 px wide, or lying down under 430 px high (owner, 22 Dec 2026: Galaxy S24 FE, 360–384 CSS px, and
//            iPhone 17 Pro Max, 440): the tablet's rules and, on top, five icons at the bottom with More, the tabs as one
//            list, tables as cards (narrow.js), windows over the whole screen
//   tablet   landscape, under 1400 px wide or under 820 px high (Samsung Galaxy Tab A11 8.7": 1340 × 800 pixels by the
//            owner, so 1340 × 800 CSS px at a pixel ratio of 1 or about 893 × 533 at 1.5, less the browser's bar — the
//            real viewport comes from Settings › This screen once released; ASSUMED until then)
//   desktop  as before
//   ultra    2400 px wide and up and at least 2.1 times as wide as high (22 Dec 2026: a 3440 × 1440 monitor): no zoom — it was
//            taken for the wall screen and everything drawn 1.79 times as big — and the width used for more columns
//   wall     long side 1920 px and up (the entrance touch screen, 43–55", hung upright since 14 Dec 2026): the whole console is zoomed by the long side / 1920, so a
//            4K screen shows the 1920 layout twice as big — readable at 3 m — and a 1920 screen is exactly the desktop
// A device may hold its own choice (Settings › This screen › Layout size): a laptop that falls under 1400 px keeps the
// desktop, a tablet can be tried at the wall size. Sets on <html>: data-size, data-pointer (coarse | fine), data-kiosk.
//
// Kiosk mode (the entrance screen): opens Overview (Farm view) full screen, goes back to it after two minutes untouched,
// no edit controls on Farm view. Kept on this device (Settings, or ?kiosk=1 / ?kiosk=0 in the address, for a browser
// started in kiosk mode). The sign-in is the console's own, kept through restarts as on any device.
import { pref, closeAllDrawers } from './ui.js';

const SIZE_KEY = 'fbc_size', KIOSK_KEY = 'fbc_kiosk';
export const WALL_W = 1920;
export const IDLE_MS = 120000;
const SIZES = ['phone', 'tablet', 'desktop', 'ultra', 'wall'];
const root = document.documentElement;

const coarseQ = matchMedia('(pointer: coarse)');
const anyCoarseQ = matchMedia('(any-pointer: coarse)');
const standaloneQ = matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)');

export const sizeChoice = () => { const s = pref.get(SIZE_KEY); return SIZES.includes(s) ? s : 'auto'; };
export function setSizeChoice(v) { pref.set(SIZE_KEY, SIZES.includes(v) ? v : null); apply(); }

// the CSS viewport without the wall zoom (innerWidth is measured unzoomed: zoom on <html> does not change it)
// wall: the long side 1920 and up and the short one 1080 and up, either way round (the entrance screen hangs upright,
// owner 14 Dec 2026); tablet: under 1400 wide or under 820 high (the Tab A11 is used upright too, 800 × 1340)
const autoSize = (w = innerWidth, h = innerHeight) =>
  w < 600 || h < 430 ? 'phone' : w >= 2400 && w / h >= 2.1 && !kioskOn() ? 'ultra' : Math.max(w, h) >= WALL_W && Math.min(w, h) >= 1080 ? 'wall' : (w < 1400 || h < 820) ? 'tablet' : 'desktop';
export const portrait = () => innerHeight > innerWidth;
export const size = () => root.dataset.size || autoSize();
export const isPhone = () => size() === 'phone';
export const isTablet = () => size() === 'tablet' || isPhone();   // what the tablet draws its own way, the phone draws so too
export const isWall = () => size() === 'wall';

export const pointer = () => coarseQ.matches ? 'coarse' : anyCoarseQ.matches ? 'coarse (also a mouse)' : 'fine';
export const standalone = () => standaloneQ.matches || navigator.standalone === true;

export const kioskOn = () => pref.get(KIOSK_KEY) === '1';
export function setKiosk(on) { pref.set(KIOSK_KEY, on ? '1' : null); apply(); }

// listeners for a change of size (rotation, a window resized, the device's choice)
const subs = new Set();
export function onSize(cb) { subs.add(cb); return () => subs.delete(cb); }

let last = '';
function apply() {
  const choice = sizeChoice();
  const s = choice === 'auto' ? autoSize() : choice;
  root.dataset.size = s;
  // the touch rules follow the main pointer (a touch laptop with a mouse keeps the desktop's sizes), and always the kiosk
  root.dataset.pointer = coarseQ.matches || kioskOn() ? 'coarse' : 'fine';
  root.dataset.kiosk = kioskOn() ? '1' : '';
  // portrait: the rail becomes a bar along the bottom (styles.css), the page gets the whole width
  root.dataset.orient = portrait() ? 'portrait' : 'landscape';
  // the wall zoom: by width, from 1920 (a 1920 screen is the desktop as it was); none at the other sizes
  const z = s === 'wall' ? Math.max(1, Math.max(innerWidth, innerHeight) / WALL_W) : 1;   // by the long side: 4K upright is 2 too
  root.style.zoom = z > 1.001 ? String(+z.toFixed(4)) : '';
  root.style.setProperty('--wall-z', String(z > 1.001 ? +z.toFixed(4) : 1));
  // viewport units grow with the zoom on <html> (100vh would be twice the screen at 4K): the CSS takes --vh instead
  if (z > 1.001) { root.style.setProperty('--vh', (innerHeight / z / 100).toFixed(3) + 'px'); root.style.setProperty('--vh100', (innerHeight / z).toFixed(1) + 'px'); }
  else { root.style.removeProperty('--vh'); root.style.removeProperty('--vh100'); }
  const key = s + '|' + root.dataset.pointer + '|' + root.dataset.kiosk + '|' + root.dataset.orient;
  if (key !== last) { last = key; subs.forEach(cb => { try { cb(s); } catch (e) { console.warn('screen', e); } }); }
}

// the wall zoom, for code that measures the screen: getBoundingClientRect is in zoomed px, clientX in unzoomed
export const wallZoom = () => Number(root.style.zoom) || 1;

// ?kiosk=1 / ?kiosk=0 in the address: kept on the device, then taken out of the address
try {
  const u = new URL(location.href), k = u.searchParams.get('kiosk');
  if (k === '1' || k === '0') {
    pref.set(KIOSK_KEY, k === '1' ? '1' : null);
    u.searchParams.delete('kiosk');
    history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash);
  }
} catch { /* no URL: nothing to read */ }

let rs = 0;
addEventListener('resize', () => { cancelAnimationFrame(rs); rs = requestAnimationFrame(apply); });
coarseQ.addEventListener?.('change', apply);
anyCoarseQ.addEventListener?.('change', apply);
apply();

// ── kiosk: back to Overview after two minutes untouched ─────────────────────
// Any touch, click, key or wheel counts. Going back closes what is open (a drawer, the side panel) by reloading the
// route: the Overview is drawn anew, Fit and all. Nothing happens while the sign-in form is on screen.
let idle = 0;
const home = () => {
  if (!kioskOn()) return;
  if (document.getElementById('shell')?.hidden !== false) { touched(); return; }   // signed out: the sign-in form is on screen
  const atHome = /^#\/dashboard\/?(overview)?$/.test(location.hash) || location.hash === '' || location.hash === '#/';
  // every drawer, without its "unsaved changes?" question (heart-test 17 Dec 2026): pressing ✕ asked it, and a drawer with
  // something typed in stayed on the screen for good, the question on top of it, as each idle answered it "no"
  closeAllDrawers();
  dispatchEvent(new CustomEvent('fbc:kiosk-home'));
  if (!atHome) location.hash = '#/dashboard';
};
const touched = () => { clearTimeout(idle); if (kioskOn()) idle = setTimeout(home, IDLE_MS); };
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(t => addEventListener(t, touched, { passive: true, capture: true }));
onSize(touched);
touched();
