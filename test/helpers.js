// Helpers shared by the tests: loads the reference games (test/fixtures), which come with their
// PGN and Stockfish's analysis already done, so the tests do not need the engine.
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const dir = new URL('./fixtures/', import.meta.url);

// The 6 games reviewed on chess.com that were used to calibrate the review
export const REFERENCE_GAMES = ['p0', 'p1', 'p2', 'p3', 'p5', 'p6'];

/** { game: { startFen, moves, ratings }, results, history } of a reference game. */
export function loadFixture(id) {
  const chess = new Chess();
  chess.loadPgn(readFileSync(new URL(`${id}.pgn`, dir), 'utf8'));
  const headers = chess.getHeaders();
  const history = chess.history({ verbose: true });
  const moves = history.map(m => ({
    san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to, fen: m.after, color: m.color,
  }));
  return {
    game: { startFen: history[0].before, moves, ratings: { w: +headers.WhiteElo, b: +headers.BlackElo } },
    results: JSON.parse(readFileSync(new URL(`${id}-analysis.json`, dir), 'utf8')),
    history,
  };
}

export const openingBook = () => JSON.parse(readFileSync(new URL('../public/data/openings.json', import.meta.url), 'utf8'));

export function readExpected() {
  return JSON.parse(readFileSync(new URL('expected.json', dir), 'utf8'));
}

// ---------------------------------------------------------------- Stylesheets (styles and contrast tests)
const CSS_DIR = new URL('../public/css/', import.meta.url);

/**
 * The style rules of a stylesheet in public/css: [{ at, selector, decls: [{ prop, value }] }], where
 * `at` is the enclosing at-rule ("" at the top level, "@media (...)" inside one). Comments are removed.
 */
export function cssRules(file) {
  const css = readFileSync(new URL(file, CSS_DIR), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const stack = [];
  let buf = '';
  for (const ch of css) {
    if (ch === '{') { stack.push(buf.trim()); buf = ''; }
    else if (ch === '}') {
      const prelude = stack.pop();
      if (!prelude.startsWith('@')) {
        const decls = buf.split(';').map(d => d.trim()).filter(Boolean).map(d => {
          const i = d.indexOf(':');
          return { prop: d.slice(0, i).trim(), value: d.slice(i + 1).trim() };
        });
        rules.push({ at: stack.filter(p => p.startsWith('@')).join(' '), selector: prelude, decls });
      }
      buf = '';
    } else buf += ch;
  }
  return rules;
}

/** The theme blocks of app.css: the top-level `:root` (dark, the default) and `:root[data-theme="light"]`. */
export const THEME_SELECTORS = [':root', ':root[data-theme="light"]'];
export const isThemeBlock = rule => !rule.at && THEME_SELECTORS.includes(rule.selector);

/** Custom properties of each theme ({ dark, light }: name → value); light inherits what it does not redefine. */
export function themeVariables() {
  const rules = cssRules('app.css').filter(isThemeBlock);
  const vars = sel => Object.fromEntries(rules.filter(r => r.selector === sel)
    .flatMap(r => r.decls.filter(d => d.prop.startsWith('--')).map(d => [d.prop, d.value])));
  const dark = vars(':root');
  return { dark, light: { ...dark, ...vars(':root[data-theme="light"]') } };
}
