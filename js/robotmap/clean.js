// The robot's map without its floor (owner, 1 Jan 2027: "let just obstacles, poles, tables, nft, doors"). The picture says it by its
// opacity (docs/robot-door.md): opaque where something stands, half clear where the robot saw floor. Only what is opaque stays, less the
// loose specks the lidar leaves. What is sent and what is kept are not touched: it is a way to look at the map.
const SOLID = 128, REACH = 2, LEAST = 8;      // opaque from here; points this many pixels apart are one thing; a thing has at least this many

// rgba: the picture's pixels, changed in place → how many were kept
export function onlyThings(rgba, w, h, { reach = REACH, least = LEAST } = {}) {
  const solid = new Uint8Array(w * h), heap = new Int32Array(w * h);
  for (let i = 0; i < solid.length; i++) solid[i] = rgba[i * 4 + 3] >= SOLID ? 1 : 0;
  let kept = 0;
  for (let i = 0; i < solid.length; i++) {
    if (solid[i] !== 1) continue;
    let n = 0, at = 0; heap[n++] = i; solid[i] = 2;
    while (at < n) {
      const p = heap[at++], x = p % w, y = (p - x) / w;
      for (let b = Math.max(0, y - reach); b <= Math.min(h - 1, y + reach); b++) for (let a = Math.max(0, x - reach); a <= Math.min(w - 1, x + reach); a++) { const q = b * w + a; if (solid[q] === 1) { solid[q] = 2; heap[n++] = q; } }
    }
    if (n < least) for (let k = 0; k < n; k++) solid[heap[k]] = 0; else kept += n;
  }
  for (let i = 0; i < solid.length; i++) rgba[i * 4 + 3] = solid[i] ? 255 : 0;
  return kept;
}

// the choice is kept on this computer, one for the plan and for the robot's page: '1' = with the floor
export const FLOOR_KEY = 'fbc_robot_floor';
let last = null;                              // the map read again every few minutes is most often the same one

// the picture to draw for a map. Anything that goes wrong gives the picture as it came: a map with its floor is better than none
export function mapPicture(m, floor) {
  if (floor || !m?.picture) return Promise.resolve(m?.picture);
  if (last?.from !== m.picture) last = { from: m.picture, to: clean(m.picture).catch(err => { console.warn('Robot map without its floor', err); return m.picture; }) };
  return last.to;
}
async function clean(from) {
  const im = new Image(); im.src = from; await im.decode();
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height);
  if (!onlyThings(px.data, c.width, c.height)) return from;
  g.putImageData(px, 0, 0);
  return c.toDataURL('image/png');
}
