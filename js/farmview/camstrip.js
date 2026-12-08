// Farm view › camera strip (8 Dec 2026): one compact card per fixed camera, under its column of the plan. No stream is
// opened here (seven streams would be too heavy on 5G) and nothing is asked for cameras without a src: a click opens
// FarmNet › Cameras on that camera, where the live player (and its pass) is.
import { el } from '../ui.js';

export function drawCamStrip(slot, fv) {
  const cells = fv.columns(slot);
  const cams = (fv.site.cameras || []).slice().sort((a, b) => a.s - b.s);
  cams.forEach(c => {
    const cell = cells[c.col];
    if (!cell) return;
    cell.append(card(c, fv));
  });
}

function card(c, fv) {
  const duo = c.kind === 'duo', live = !!c.src;
  const a = el('a', 'fvc-card' + (duo ? ' is-duo' : '') + (live ? ' is-live' : ''));
  a.href = '#/farmnet/cameras/' + c.id;
  a.dataset.go = '1';
  a.title = `${c.ref} · ${c.where}`;
  a.onclick = e => { e.preventDefault(); fv.go('#/farmnet/cameras/' + c.id); };
  const head = el('div', 'fvc-head');
  head.append(el('span', 'fvc-id', c.id), el('span', 'fvc-pill ' + (live ? 'is-live' : 'is-off'), live ? 'Live' : 'Not connected yet'));
  const pic = el('div', 'fvc-pic');
  if (duo) { pic.append(el('span', 'fvc-lens', 'L'), el('span', 'fvc-lens', 'R')); }
  else pic.append(el('span', 'fvc-lens', '▶'));
  a.append(head,
    el('div', 'fvc-kind', duo ? `${c.model.replace(/ PoE$/, '')} · two lenses` : `Single · ${c.model}`),
    pic,
    el('div', 'fvc-where', c.where));
  return a;
}
