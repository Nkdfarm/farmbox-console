// What a phone needs beyond the styles (owner, 22 Dec 2026): the bar's More, a page's tabs as one list, tables as cards.
// The looks are in styles.css under "narrow screens"; nothing here changes a wider screen, but for a table on a tablet that
// would have to be moved sideways: that one becomes cards too, two on a line.
import { el } from './ui.js';
import { isPhone, isTablet, onSize } from './screen.js';

// ── More: the bar shows four sections; the button opens it over the page with every section, by name ──────────────────
export function installMore() {
  const rail = document.querySelector('.rail'), btn = document.getElementById('railMore');
  const set = on => { rail.classList.toggle('is-open', on); btn.setAttribute('aria-expanded', String(on)); };
  btn.addEventListener('click', e => { e.stopPropagation(); set(!rail.classList.contains('is-open')); });
  rail.addEventListener('click', e => { if (e.target.closest('a, .rail-foot button')) set(false); });   // the section already open too
  document.addEventListener('click', e => { if (!rail.contains(e.target)) set(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && rail.classList.contains('is-open')) { set(false); btn.focus(); } });
  onSize(() => set(false));
}

// ── a section's tabs as one list ──────────────────────────────────────────────────────────────────────────────────────
export function tabList(sec, tabs, active) {
  const s = el('select', 'sec-pick');
  s.setAttribute('aria-label', 'Page');
  tabs.forEach(([key, label]) => s.append(new Option(label, key, false, key === active)));
  s.onchange = () => { location.hash = `#/${sec}/${s.value}`; };
  return s;
}

// ── tables as cards ───────────────────────────────────────────────────────────────────────────────────────────────────
// Each cell is given its column's name (data-th), which the styles write beside it; a row is then a card. A table with no
// heads has its cells wrap (as-lines); those that are a grid to be read across (GRID) stay tables. Named again when a page fills its table later.
const GRID = '.hm-grid, .no-cards, .pr-table';
function nameCells(t) {
  if (t.matches(GRID)) return;
  const head = t.tHead?.rows[t.tHead.rows.length - 1] || (t.rows[0] && [...t.rows[0].cells].every(c => c.tagName === 'TH') ? t.rows[0] : null);
  if (!head) { if (isPhone() && t.rows[0]?.cells.length > 2) t.classList.add('as-lines'); return; }   // no names to give: the cells simply wrap
  if (head.cells.length < 3) return;
  const names = [];
  [...head.cells].forEach(c => { for (let i = 0; i < c.colSpan; i++) names.push(c.textContent.trim()); });
  t.classList.add('as-cards');
  head.classList.add('cards-head');
  for (const r of t.rows) {
    if (r === head || r.parentNode === t.tHead) continue;
    let i = 0;
    for (const c of r.cells) {
      const name = c.colSpan > 1 ? '' : names[i] || '';
      if (c.dataset.th !== name) c.dataset.th = name;
      i += c.colSpan;
    }
  }
}
export function installCards() {
  let queued = false;
  // too wide for where it stands: only a tablet asks, a phone makes every table cards
  const tooWide = t => t.classList.contains('as-cards') || (t.parentElement?.clientWidth && t.offsetWidth > t.parentElement.clientWidth + 2);
  const run = () => {
    queued = false;
    if (isTablet()) document.querySelectorAll('#page table, .drawer table').forEach(t => { if (isPhone() || tooWide(t)) nameCells(t); });
  };
  const ask = () => { if (!queued && isTablet()) { queued = true; requestAnimationFrame(run); } };
  let width = innerWidth;
  new MutationObserver(ask).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('toggle', ask, true);   // a <details> opened: its table has a width now
  // the size changed, the screen turned or the window made wider: the tables are measured again (screen.js sets the size in
  // the frame before this one)
  const again = () => {
    document.querySelectorAll('table.as-cards, table.as-lines').forEach(t => t.classList.remove('as-cards', 'as-lines'));
    ask();
  };
  onSize(again);
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; requestAnimationFrame(again); } });
  ask();
}
