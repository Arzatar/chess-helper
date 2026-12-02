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
