// The app's own move category icons: a circle in the category color with a defined border and a
// white stroked symbol (no emojis or font characters, so they look the same on every PC). They
// are drawn on a 20×20 grid. Every color comes from app.css (--cls-<category> and the --cls-*
// roles of the icon), the single source of truth shared with the chart and the rest of the page.
import { CLASSES } from './eval.js';

// The glyphs are drawn in currentColor: once as a thin dark outline and once in white on top
const line = 'fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"';
const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="1.25" fill="currentColor"/>`;
const bang = x => `<path d="M${x} 5.4V10.9" ${line}/>${dot(x, 14.4)}`;
const question = x => `<path d="M${x - 2.3} 7.4c0-1.5 1-2.5 2.4-2.5s2.4 1 2.4 2.3c0 1.9-2.4 2.1-2.4 4" ${line}/>${dot(x + 0.1, 14.4)}`;

const GLYPHS = {
  brilliant: bang(7.6) + bang(12.4),
  great: bang(10),
  best: '<path d="M10 4.4l1.65 3.5 3.8.5-2.8 2.6.7 3.8L10 13l-3.35 1.8.7-3.8-2.8-2.6 3.8-.5z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>',
  excellent: `<path d="M5.6 9.4h2.1v5.4H5.6z" ${line} stroke-width="1.7"/><path d="M7.7 9.4l2.4-4.1c.9-.3 1.7.3 1.5 1.3l-.5 2.4h3.1c.8 0 1.4.8 1.2 1.6l-.8 3.3c-.2.6-.7 1-1.3 1H7.7" ${line} stroke-width="1.7"/>`,
  good: `<path d="M5.6 10.3l2.9 2.9 5.9-6.4" ${line} stroke-width="2.4"/>`,
  book: `<path d="M10 6.6c-1.5-1-3.3-1.3-5-.9v8.2c1.7-.4 3.5-.1 5 .9 1.5-1 3.3-1.3 5-.9V5.7c-1.7-.4-3.5-.1-5 .9zM10 6.6v8.2" ${line} stroke-width="1.6"/>`,
  inaccuracy: question(7.6) + bang(13.4),
  mistake: question(10),
  miss: `<path d="M6.6 6.6l6.8 6.8M13.4 6.6l-6.8 6.8" ${line} stroke-width="2.4"/>`,
  blunder: question(6.5) + question(13.5),
};

// Thin dark outline under the white glyph: white on the yellow/light-green circles is only
// 1.6–2.2:1, and the glyph is what tells the categories apart without color (color-blind users).
function outline(glyph) {
  return glyph
    .replace(/stroke-width="([\d.]+)"/g, (_, w) => `stroke-width="${(+w + 1.6).toFixed(1)}"`)
    .replace(/<circle([^>]*?)fill="currentColor"\/>/g, '<circle$1fill="currentColor" stroke="currentColor" stroke-width="1.6"/>');
}

/** SVG icon of a category (size in pixels; without a size it fills its container). */
export function classIcon(cls, { size, x = 0, y = 0 } = {}) {
  if (!CLASSES[cls]) throw new Error(`Unknown category: ${cls}`);
  const dims = size ? `x="${x}" y="${y}" width="${size}" height="${size}"` : 'width="100%" height="100%"';
  return `<svg class="cls-icon" ${dims} viewBox="0 0 20 20" aria-hidden="true">` +
    `<circle cx="10" cy="10" r="9.1" style="fill:var(--cls-${cls});stroke:var(--cls-edge)" stroke-width="1.2"/>` +
    '<circle cx="10" cy="10" r="8.2" fill="none" style="stroke:var(--cls-shine)" stroke-width=".8"/>' +
    // Ring for light surfaces (transparent in the dark theme): keeps the icon at 3:1 or more
    '<circle cx="10" cy="10" r="9.5" fill="none" style="stroke:var(--cls-ring)" stroke-width="1"/>' +
    `<g style="color:var(--cls-outline)">${outline(GLYPHS[cls])}</g>` +
    `<g style="color:var(--cls-glyph)">${GLYPHS[cls]}</g></svg>`;
}
