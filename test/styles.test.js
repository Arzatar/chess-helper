// One system of values (design guide, rule 3; docs/redesign-plan.md, Phase 2): app.css takes every
// color, radius, font size and duration from a variable. Loose values only live in the theme blocks
// (`:root` for dark and the shared values, `:root[data-theme="light"]`), plus the short list of
// justified exceptions below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cssRules, isThemeBlock, themeVariables } from './helpers.js';
import { CLASS_ORDER } from '../public/js/eval.js';

const rules = cssRules('app.css');

// Justified exceptions: [selector, property, why]
const EXCEPTIONS = [
  ['.play-status.thinking::after', 'animation', 'the "thinking…" dots are a looping indicator, not a transition: 4 steps over 1.2 s'],
  ['*, *::before, *::after', 'animation-duration', 'reduce motion: the 1 ms of the guide (tokens.css)'],
  ['*, *::before, *::after', 'transition-duration', 'reduce motion: the 1 ms of the guide (tokens.css)'],
  [':root[data-motion="reduce"] *, :root[data-motion="reduce"] *::before, :root[data-motion="reduce"] *::after', 'animation-duration', 'reduce motion chosen in Settings: the same 1 ms'],
  [':root[data-motion="reduce"] *, :root[data-motion="reduce"] *::before, :root[data-motion="reduce"] *::after', 'transition-duration', 'reduce motion chosen in Settings: the same 1 ms'],
];
const excepted = (rule, prop) => EXCEPTIONS.some(([sel, p]) => sel === rule.selector && p === prop);

const COLOR = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklch|color)\(|\b(white|black|red|green|blue|gr[ae]y|yellow|orange|purple|pink|brown|silver)\b/i;
const DURATION = /(^|[\s,(])\d*\.?\d+m?s\b/;
const CURVE = /\b(ease|ease-in|ease-out|ease-in-out|linear)\b|cubic-bezier\(|steps\(/;
const noVars = value => value.replace(/var\(--[\w-]+\)/g, 'var()');
const onlyVars = value => value.replace(/var\(--[\w-]+\)/g, '').replace(/[\s,/]|!important/g, '') === '';

/** Every declaration outside the theme blocks, with where it is. */
const declarations = rules.filter(r => !isThemeBlock(r)).flatMap(rule => rule.decls.map(d => ({ ...d, rule, where: `${rule.at ? `${rule.at} ` : ''}${rule.selector} { ${d.prop}: ${d.value} }` })));

test('the theme blocks exist and the stylesheet was read', () => {
  assert.ok(rules.some(r => !r.at && r.selector === ':root'), 'dark theme block (:root)');
  assert.ok(rules.some(r => !r.at && r.selector === ':root[data-theme="light"]'), 'light theme block');
  assert.ok(declarations.length > 300, `${declarations.length} declarations`);
});

test('no loose colors outside the theme blocks', () => {
  const bad = declarations.filter(d => COLOR.test(noVars(d.value)) && !excepted(d.rule, d.prop));
  assert.deepEqual(bad.map(d => d.where), []);
});

test('radii come from the scale (4 / 8 / 12, pill, round)', () => {
  const bad = declarations.filter(d => /radius/.test(d.prop) && d.value !== '0' && !onlyVars(d.value) && !excepted(d.rule, d.prop));
  assert.deepEqual(bad.map(d => d.where), []);
  const { dark } = themeVariables();
  assert.equal(dark['--radius-pill'], '999px');
  assert.equal(dark['--radius-round'], '50%');
});

test('durations and curves come from the guide', () => {
  const bad = declarations.filter(d => /^(transition|animation)/.test(d.prop) && (DURATION.test(noVars(d.value)) || CURVE.test(noVars(d.value))) && !excepted(d.rule, d.prop));
  assert.deepEqual(bad.map(d => d.where), []);
});

test('font sizes from the type scale, one font, weights 400 and 600 only', () => {
  const bad = declarations.filter(d => {
    if (excepted(d.rule, d.prop)) return false;
    if (d.prop === 'font-size' || d.prop === 'font-family') return !onlyVars(d.value) && d.value !== 'inherit';
    if (d.prop === 'font') return d.value !== 'inherit' && !/^var\(--text-[\w-]+\) var\(--font-(ui|mono)\)$/.test(d.value);
    if (d.prop === 'font-weight') return !['400', '600', 'inherit'].includes(d.value);
    return false;
  });
  assert.deepEqual(bad.map(d => d.where), []);
});

test("tokens.css is the guide's and loads before app.css", () => {
  const tokens = readFileSync(new URL('../public/css/tokens.css', import.meta.url), 'utf8');
  for (const v of ['--radius-control: 4px', '--radius-overlay: 8px', '--radius-card: 12px', '--space-4: 16px',
    '--font-ui: "Segoe UI Variable Text"', '--text-caption: 12px/16px', '--text-body: 14px/20px', '--text-body-lg: 18px/24px',
    '--text-subtitle: 20px/28px', '--text-title: 28px/36px', '--dur-fast: 100ms', '--dur-med: 200ms', '--dur-slow: 300ms',
    '--ease-standard: cubic-bezier(0.2, 0, 0, 1)']) assert.ok(tokens.includes(v), v);
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const t = html.indexOf('/css/tokens.css'), a = html.indexOf('/css/app.css');
  assert.ok(t > 0 && t < a, 'tokens.css before app.css');
});

test('board colors: three boards, the same in both themes, blue by default (design.md §4.1)', () => {
  const { dark, light } = themeVariables();
  for (const board of ['blue', 'brown', 'green']) {
    for (const square of ['light', 'dark']) {
      const name = `--board-${board}-${square}`;
      assert.match(dark[name] || '', /^#[0-9a-f]{6}$/, name);
      assert.equal(light[name], dark[name], `${name}: the same in light`);
    }
  }
  assert.equal(dark['--board-light'], 'var(--board-blue-light)');
  assert.equal(dark['--board-dark'], 'var(--board-blue-dark)');
  // The other two boards are chosen with data-board on the root, using only those variables
  for (const board of ['brown', 'green']) {
    const rule = rules.find(r => r.selector.startsWith(`:root[data-board="${board}"]`));
    assert.ok(rule, `${board} board rule`);
    assert.deepEqual(rule.decls.map(d => d.value), [`var(--board-${board}-light)`, `var(--board-${board}-dark)`]);
  }
});

test('category colors: one --cls-* variable per category, shared by both themes', () => {
  const { dark, light } = themeVariables();
  for (const cls of CLASS_ORDER) {
    assert.match(dark[`--cls-${cls}`] || '', /^#[0-9a-f]{6}$/, cls);
    assert.equal(light[`--cls-${cls}`], dark[`--cls-${cls}`], `${cls}: the same color in light`);
  }
  assert.equal(dark['--cls-ring'], 'transparent', 'no ring in dark');
  assert.match(light['--cls-ring'], /^#[0-9a-f]{6}$/, 'ring in light');
});

test('the scripts draw with the CSS roles: no hex or rgb colors in public/js', () => {
  const dir = new URL('../public/js/', import.meta.url);
  const bad = [];
  for (const f of readdirSync(dir).filter(f => f.endsWith('.js'))) {
    readFileSync(new URL(f, dir), 'utf8').split(/\r?\n/).forEach((line, i) => {
      if (!/^\s*(\/\/|\*)/.test(line) && /#[0-9a-f]{3,8}\b(?![\w-])|rgba?\(/i.test(line)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 80)}`);
    });
  }
  assert.deepEqual(bad, []);
});
