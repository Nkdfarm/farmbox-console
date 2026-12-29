// The robot's pictures: signed for an hour, all the ones on screen in one request, asked again only for new ones; and one in its frame.
import { api, URL_BASE } from '../api.js';
import { el, num, farmTime, fmtDate } from '../ui.js';

const BUCKET = 'robot-photos';
export const SIDE = { left: 'left side', right: 'right side' }, WAY = { in: 'going in', out: 'coming out' };
const many = (n, one, more) => `${num(n)} ${Number(n) === 1 ? one : more}`;
// what the robot's vision saw, in words. A picture it never looked at is not one on which it saw nothing
export const sawWords = seen => sawText(seen) || (seen && Object.keys(seen).length ? 'nothing recognised' : 'not looked at by its vision');
export function sawText(seen) {
  const x = seen || {}, out = [];
  if (x.plants != null) out.push(many(x.plants, 'plant', 'plants'));
  if (x.holes != null) out.push(Number(x.holes) ? many(x.holes, 'empty hole', 'empty holes') : 'no empty hole');
  for (const i of Array.isArray(x.items) ? x.items : []) if (i?.what) out.push(i.count != null ? `${num(i.count)} ${i.what}` : String(i.what));
  return out.join(' · ');
}

const signed = new Map();
export async function signAll(paths) {
  const want = [...new Set(paths.filter(Boolean))].filter(p => !(signed.get(p)?.until > Date.now()));
  if (!want.length) return;
  try {
    const res = await api('/storage/v1/object/sign/' + BUCKET, { method: 'POST', body: JSON.stringify({ expiresIn: 3600, paths: want }), quiet: true });
    (res || []).forEach(x => { if (x?.signedURL && x.path) signed.set(x.path, { url: URL_BASE + '/storage/v1' + x.signedURL, until: Date.now() + 50 * 60e3 }); });
  } catch { /* offline, or the file is gone: the frame says so */ }
}
// small: its small copy when it has one
export function picture(p, where, { cls = '', small = false } = {}) {
  const box = el('div', 'rmap-pic-box' + (cls ? ' ' + cls : '')), url = signed.get(small && p.thumb ? p.thumb : p.path)?.url;
  const none = () => box.replaceChildren(el('span', 'hint', navigator.onLine === false ? 'The picture needs a connection' : 'Picture not found'));
  if (!url) { none(); return box; }
  const im = el('img'); im.loading = 'lazy'; im.decoding = 'async'; im.onerror = none; im.src = url;
  im.alt = [where, SIDE[p.side], fmtDate(p.at), farmTime(p.at), sawText(p.seen)].filter(Boolean).join(', ');
  box.append(im);
  return box;
}
