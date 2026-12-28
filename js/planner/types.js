// The kinds of crop the planner draws: a colour and a small picture each (owner, 28 Dec 2026). The colour follows the kind, never the row.
// Lettuce, the cooking leaves and microgreens share the green: the picture and the name tell them apart. The colours are in styles.css (--crop-…), muted, no pink
// and no violet, and the same on Irrigation and Recipes: a recipe has the colour of the crop it is named after (owner, 28 Dec 2026).
export const TYPES = {
  rocket: { label: 'Rocket', color: 'var(--crop-rocket)', icon: 'M8 14V3M8 5.5L5 4M8 5.5l3-1.5M8 8.5L4 7M8 8.5L12 7M8 11.5L5 10M8 11.5l3-1.5' },
  lettuce: { label: 'Lettuce', color: 'var(--crop-leaf)', icon: 'M8 13.5V6M8 13.5C4 13.5 2 10.5 2.5 7C5.5 7.5 8 10 8 13.5M8 13.5C12 13.5 14 10.5 13.5 7C10.5 7.5 8 10 8 13.5M8 6C6 4.5 6.5 3 8 2C9.5 3 10 4.5 8 6' },
  spinach: { label: 'Chard, spinach', color: 'var(--crop-leaf)', icon: 'M8 14V6M8 11C4 9.5 3.5 5 8 2C12.5 5 12 9.5 8 11' },
  herbs: { label: 'Herbs', color: 'var(--crop-herbs)', icon: 'M8 14V6M8 12.5C5 12.5 3.5 10.5 3.5 9C6.5 9 8 10.5 8 12.5M8 9.5C11 9.5 12.5 7.5 12.5 6C9.5 6 8 7.5 8 9.5M8 6C6.3 4.8 6.3 3 8 2C9.7 3 9.7 4.8 8 6' },
  pepper: { label: 'Pepper', color: 'var(--crop-pepper)', icon: 'M8 5C4 3.8 3 7 4.2 10.5C5 13.5 7 14 8 12.8C9 14 11 13.5 11.8 10.5C13 7 12 3.8 8 5M8 5C8 3.5 8.6 2.5 10 2' },
  cucumber: { label: 'Cucumber', color: 'var(--crop-cucumber)', icon: 'M3.4 12.6C2 11 2.8 9 4.4 7.4L7.4 4.4C9 2.8 11 2 12.6 3.4C14 5 13.2 7 11.6 8.6L8.6 11.6C7 13.2 5 14 3.4 12.6M6.5 9.5v.1M9.5 6.5v.1' },
  tomato: { label: 'Tomato', color: 'var(--crop-tomato)', icon: 'M8 5C4.5 4 2.8 6.5 2.8 9C2.8 12 5.3 13.8 8 13.8C10.7 13.8 13.2 12 13.2 9C13.2 6.5 11.5 4 8 5M8 5V2M8 5L5.6 3.4M8 5l2.4-1.6' },
  strawberry: { label: 'Strawberry', color: 'var(--crop-strawberry)', icon: 'M8 5C5 4 3 5.5 3.4 8C4 11.2 6.3 13.4 8 14.2C9.7 13.4 12 11.2 12.6 8C13 5.5 11 4 8 5M8 5V2.4M6.3 8.3v.1M9.7 8.3v.1M8 11v.1' },
  micro: { label: 'Microgreens', color: 'var(--crop-leaf)', icon: 'M4 14V9M8 14V6M12 14V9M4 9C2.5 9 2 7.5 2 6.5C3.5 6.5 4 7.5 4 9M8 6C6.5 6 6 4.5 6 3.5C7.5 3.5 8 4.5 8 6M12 9C13.5 9 14 7.5 14 6.5C12.5 6.5 12 7.5 12 9' },
  other: { label: 'Other', color: 'var(--crop-other)', icon: 'M8 14V6M8 9C5 9 4 7 4 5C7 5 8 7 8 9M8 7C11 7 12 5 12 3C9 3 8 5 8 7' },
  unknown: { label: 'Not known', color: 'var(--crop-other)', icon: 'M5.7 6C5.7 4.6 6.7 3.8 8 3.8C9.3 3.8 10.3 4.7 10.3 5.9C10.3 7.6 8 7.7 8 9.6M8 12.2v.1' },
  none: { label: 'Empty', color: 'transparent', icon: 'M8 3.5A4.5 4.5 0 1 0 8 12.5A4.5 4.5 0 1 0 8 3.5' },
};
const BY_NAME = [[/microgreen/, 'micro'], [/rocket|arugula/, 'rocket'], [/lettuce|escarole|fris[eé]e|radicchio|endive|m[aâ]che/, 'lettuce'], [/pepper|chilli|paprika/, 'pepper'],
  [/cucumber|courgette/, 'cucumber'], [/tomato/, 'tomato'], [/strawberr/, 'strawberry'], [/chard|spinach|kale|pak choi|tatsoi|mizuna|watercress/, 'spinach']];
export function typeOf(crop) {
  if (!crop) return 'none';
  const n = String(crop.name || crop.crop || '').toLowerCase();
  return BY_NAME.find(([re]) => re.test(n))?.[1] || ({ herbs: 'herbs', microgreens: 'micro', leafy: 'spinach', mixed_leafy: 'spinach' }[crop.category] || 'other');
}
// a recipe of FarmNet, by its name: "Tomato x4" is tomato; one that feeds several crops, or none in particular, is grey
export const kindOfRecipe = name => BY_NAME.find(([re]) => re.test(String(name || '').toLowerCase()))?.[1] || (/herb|basil|coriander|parsley|chive/i.test(name || '') ? 'herbs' : 'other');
export const recipeColour = name => TYPES[kindOfRecipe(name)].color;
const NS = 'http://www.w3.org/2000/svg';
export function glyph(type, cls = 'tp-g') {
  const t = TYPES[type] || TYPES.other, s = document.createElement('span');
  s.className = cls; s.style.setProperty('--c', t.color); s.dataset.kind = TYPES[type] ? type : 'other';
  const v = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  v.setAttribute('viewBox', '0 0 16 16'); v.setAttribute('aria-hidden', 'true'); p.setAttribute('d', t.icon);
  v.append(p); s.append(v);
  return s;
}
