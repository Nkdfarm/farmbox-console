// Farm view › camera strip (8 Dec 2026; modular 9 Dec): one card per fixed camera, filling its modules of the plan. No stream is
// opened here (seven streams would be too heavy on 5G) and no pass is asked: a click opens
// FarmNet › Cameras on that camera, where the live player (and its pass) is.
// Live or not comes from the farm's camera rows (0309): a drawn camera whose row a farm box reports live (src) is lit; the
// cards are drawn "Not connected yet" at once and lit when the rows come.
import { el } from '../ui.js';
import { cameraRows } from '../cameras.js';

export function drawCamStrip(slot, fv) {
  const cells = fv.columns(slot, 'cams');   // modular: S2 · S1 · D1 (Bays 1–2) · D2 · D3 · S3 (Bay 7) · S4 (Bay 8)
  const cams = (fv.site.cameras || []).slice().sort((a, b) => a.s - b.s);
  const cards = [];
  cams.forEach(c => {
    const cell = cells[c.col];
    if (!cell) return;
    const a = card(c, fv, false);
    cell.append(a); cards.push([c, a]);
  });
  if (!fv.farm?.id || !cards.length) return;
  cameraRows([fv.farm.id]).then(d => {
    cards.forEach(([c, a]) => {
      const row = d.cameras.find(r => r.farm_id === fv.farm.id && r.code === c.id && r.src);
      if (row && a.isConnected) a.replaceWith(card(c, fv, true));
    });
  }).catch(() => { /* offline: the cards stay as drawn */ });
}

function card(c, fv, live) {
  const duo = c.kind === 'duo';
  const a = el('a', 'fvc-card' + (duo ? ' is-duo' : '') + (live ? ' is-live' : ''));
  a.href = '#/farmnet/cameras/' + c.id;
  a.dataset.go = '1';
  a.title = `${c.ref} · ${c.where}`;
  a.onclick = e => { e.preventDefault(); fv.go('#/farmnet/cameras/' + c.id); };
  // pointing at the card (or reaching it with Tab) lights the camera's field of view on the plan (owner, 10 Dec 2026)
  const light = on => a.closest('.fv-board')?.querySelectorAll(`.fv-cam-g[data-cam="${c.id}"]`).forEach(g => g.classList.toggle('is-lit', on));
  a.addEventListener('mouseenter', () => light(true)); a.addEventListener('mouseleave', () => light(false));
  a.addEventListener('focus', () => light(true)); a.addEventListener('blur', () => light(false));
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
