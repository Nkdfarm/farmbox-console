// ═══════════════════════════════════════════════════════════════════════════
// Reports — what is captured (owner, 1 Dec 2026, migration 0297): the screen as it is the moment the build failed (or
// the person pressed Report), the last 30 operations of the Timeline, and the screen's own facts.
//
// The picture is drawn from the page itself by modern-screenshot 4.7.0 (MIT, jsdelivr, loaded only when a report is
// opened): no permission prompt, nothing leaves the browser until Send. What it cannot draw stays blank: the camera's
// player (another site's frame) and the 3D map's canvas when the browser keeps it from being read. A picture that is not
// ready within SHOT_MS is left out, and the report says so — it never holds the report.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, api, getSession } from './api.js';
import { VERSION } from './update.js';
import { compactOps, OPS_N } from './report-rules.js';

const LIB = 'https://cdn.jsdelivr.net/npm/modern-screenshot@4.7.0/+esm';
const SHOT_MS = 20000;              // a full dashboard takes 5 to 7 s to draw (live, 2 Dec 2026), the library's first load more
const MAX_W = 1600;                   // the picture is at most this wide (a 4K screen is drawn at less than its size)
const timed = (p, ms) => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error('no picture in time')), ms))]);

// the screen as it is now → a JPEG Blob, or null
export async function screenshot() {
  try {
    const m = await timed(import(LIB), SHOT_MS);
    const w = innerWidth, h = innerHeight;
    const blob = await timed(m.domToBlob(document.body, {
      width: w, height: h, scale: Math.min(1, MAX_W / w), type: 'image/jpeg', quality: 0.72, backgroundColor: getComputedStyle(document.body).backgroundColor || '#111',
      // a frame of another site cannot be drawn; a script draws nothing; the notices ("Taking a picture…") stay out
      filter: n => !(n instanceof HTMLIFrameElement) && !(n instanceof HTMLScriptElement) && !n.classList?.contains('toast'),
      font: false, timeout: 3000,
    }), SHOT_MS);
    return blob && blob.size ? blob : null;
  } catch (e) {
    console.warn('report: no screenshot', e);
    return null;
  }
}

// the last operations of the farm's Timeline (newest first), as the report carries them; [] when they cannot be read
export async function lastOperations(farmId) {
  if (!farmId) return [];
  try {
    // read while the picture is drawn, which keeps the page busy: the same 20 s (8 s gave none on the live dashboard)
    const d = await timed(rpc('operations', { p_farm: farmId, p_limit: OPS_N }, { quiet: true }), SHOT_MS);
    return compactOps(d?.ops || []);
  } catch { return []; }
}

// the screen's own facts
export function screenFacts() {
  return {
    route: (location.hash || '#/').split('?')[0], version: VERSION, at: new Date().toISOString(),
    viewport: `${innerWidth}×${innerHeight}@${devicePixelRatio || 1}`, agent: navigator.userAgent.slice(0, 200),
    online: navigator.onLine,
  };
}

// the picture into the author's own folder of the farm (bucket reports, 0297) → its path
export async function uploadShot(farmId, blob) {
  const me = getSession()?.user?.id;
  if (!blob || !farmId || !me) return null;
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const path = `${farmId}/${me}/${name}`;
  await api(`/storage/v1/object/reports/${path}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob, quiet: true });
  return path;
}
