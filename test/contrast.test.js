// Contrast of the color roles in both themes (docs/design.md §3), with the WCAG 2.2 formula: text
// at 4.5:1 or more, controls, borders and graphics at 3:1 or more. The values are read from the
// theme blocks of app.css, so a color change that breaks a pair fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { themeVariables } from './helpers.js';
import { CLASS_ORDER } from '../public/js/eval.js';

const themes = themeVariables();

/** The color of a role as [r, g, b, a] (0–255, alpha 0–1), following var() references. */
function color(vars, name, seen = []) {
  const value = vars[name];
  assert.ok(value, `${name} is defined`);
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if (ref) { assert.ok(!seen.includes(ref[1]), `${name}: circular`); return color(vars, ref[1], [...seen, name]); }
  if (value === 'transparent') return [0, 0, 0, 0];
  let m = value.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = value.match(/^#([0-9a-f]{3})$/i);
  if (m) return [...m[1]].map(c => parseInt(c + c, 16)).concat(1);
  m = value.match(/^rgba?\(([^)]+)\)$/);
  if (m) { const [r, g, b, a = 1] = m[1].split(',').map(Number); return [r, g, b, a]; }
  throw new Error(`${name}: unsupported color ${value}`);
}

const over = ([r, g, b, a], [br, bg, bb]) => [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a), 1];
const luminance = rgb => {
  const [r, g, b] = rgb.slice(0, 3).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast of the role `fg` over the role `bg` (translucent colors are blended first). */
function contrast(vars, fg, bg) {
  const back = color(vars, bg);
  const front = over(color(vars, fg), back);
  const [l1, l2] = [luminance(front), luminance(back)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

const SURFACES = ['--bg', '--bg-2', '--panel', '--panel-2'];
// [foreground, backgrounds]: text pairs need 4.5:1
const TEXT = [
  ['--text', [...SURFACES, '--surface-hover', '--surface-selected', '--surface-current', '--surface-overlay', '--success-bg', '--error-bg']],
  ['--text-2', SURFACES],
  ['--muted', SURFACES],
  ['--accent-text', SURFACES],
  ['--on-accent', ['--accent', '--accent-hover']],
  ['--warning', ['--bg', '--bg-2', '--panel', '--panel-2']],
  ['--error-text', ['--panel', '--panel-2', '--error-bg']],
  ['--on-side-white', ['--side-white']],
  ['--on-side-black', ['--side-black']],
  ['--on-warning', ['--warning']],
  ['--on-danger', ['--danger']],
];
// Controls, borders, icons and graphics need 3:1
const CONTROLS = [
  ['--control-border', SURFACES],
  ['--accent-text', SURFACES],             // focus ring and accent borders
  ['--update', ['--bg-2']],                // the update arrow in the title bar
  ['--danger', ['--panel', '--panel-2']],  // border and icon of destructive actions
  ['--accent-text', ['--success-bg']],     // success notice: border and icon
  ['--error-text', ['--error-bg']],        // error notice and banner icon
  ['--warning', ['--panel-2']],            // warning notice
  ['--text-2', ['--panel-2']],             // info notice icon
];

for (const theme of ['dark', 'light']) {
  const vars = themes[theme];
  const check = (pairs, min) => {
    const bad = [];
    for (const [fg, bgs] of pairs) {
      for (const bg of bgs) {
        const c = contrast(vars, fg, bg);
        if (c < min) bad.push(`${fg} on ${bg}: ${c.toFixed(2)}:1`);
      }
    }
    return bad;
  };

  test(`${theme} theme: text at 4.5:1 or more`, () => assert.deepEqual(check(TEXT, 4.5), []));
  test(`${theme} theme: controls, borders and icons at 3:1 or more`, () => assert.deepEqual(check(CONTROLS, 3), []));

  test(`${theme} theme: every category icon stands out from the panels (3:1, with the ring in light)`, () => {
    const ring = color(vars, '--cls-ring');
    const bad = [];
    for (const bg of ['--panel', '--panel-2']) {
      for (const cls of CLASS_ORDER) {
        const fill = contrast(vars, `--cls-${cls}`, bg);
        // The 1 px ring is the icon's edge when it is opaque; otherwise the fill must do it
        const edge = ring[3] === 1 ? contrast(vars, '--cls-ring', bg) : 0;
        if (Math.max(fill, edge) < 3) bad.push(`${cls} on ${bg}: ${fill.toFixed(2)}:1${ring[3] === 1 ? `, ring ${edge.toFixed(2)}:1` : ''}`);
      }
    }
    assert.deepEqual(bad, []);
  });
}

// The boards (design.md §4.1): black pieces stand out on the dark squares, the black outline of the
// white pieces on the light ones, and the two square colors can be told apart. The values are the
// ones measured in design.md, so a color change shows up here.
test('board colors: pieces stand out on every board (design.md §4.1)', () => {
  const vars = themes.dark;
  const near = (v, expected) => Math.abs(v - expected) < 0.02;
  const expected = {
    blue: { piece: 7.89, outline: 16.24, squares: 2.06 },
    brown: { piece: 6.67, outline: 15.30, squares: 2.29 },
    green: { piece: 6.27, outline: 17.80, squares: 2.84 },
  };
  for (const [board, e] of Object.entries(expected)) {
    const piece = contrast(vars, '--piece-black', `--board-${board}-dark`);
    const outline = contrast(vars, '--piece-black', `--board-${board}-light`);
    const squares = contrast(vars, `--board-${board}-light`, `--board-${board}-dark`);
    assert.ok(piece >= 4.5 && near(piece, e.piece), `${board}: black piece on a dark square ${piece.toFixed(2)}:1`);
    assert.ok(outline >= 4.5 && near(outline, e.outline), `${board}: white piece outline on a light square ${outline.toFixed(2)}:1`);
    assert.ok(squares >= 2 && near(squares, e.squares), `${board}: light vs dark square ${squares.toFixed(2)}:1`);
  }
  // Blue, the default, gives the black pieces the most contrast
  assert.ok(contrast(vars, '--piece-black', '--board-blue-dark') > contrast(vars, '--piece-black', '--board-brown-dark'));
});

test('the documented values hold (design.md §3.2, §3.3)', () => {
  const near = (v, expected) => Math.abs(v - expected) < 0.02;
  assert.ok(near(contrast(themes.dark, '--text', '--panel'), 12.10), 'dark text on panel 12.10:1');
  assert.ok(near(contrast(themes.dark, '--on-accent', '--accent'), 7.29), 'dark text on the green 7.29:1');
  assert.ok(near(contrast(themes.light, '--text', '--panel'), 16.81), 'light text on panel 16.81:1');
  assert.ok(near(contrast(themes.light, '--cls-ring', '--panel'), 6.82), 'light category ring 6.82:1');
  // Without the ring, Inaccuracy yellow on white is far below 3:1: that is why the ring exists
  assert.ok(contrast(themes.light, '--cls-inaccuracy', '--panel') < 2);
});
