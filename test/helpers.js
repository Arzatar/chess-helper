// Utilidades compartidas por las pruebas: carga las partidas de referencia (test/fixtures), que
// traen el PGN y el análisis de Stockfish ya hecho, así las pruebas no necesitan el motor.
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const dir = new URL('./fixtures/', import.meta.url);

// Las 6 partidas revisadas en chess.com que se usaron para calibrar la revisión
export const REFERENCE_GAMES = ['p0', 'p1', 'p2', 'p3', 'p5', 'p6'];

/** { game: { startFen, moves, ratings }, results, history } de una partida de referencia. */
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
    results: JSON.parse(readFileSync(new URL(`${id}-analisis.json`, dir), 'utf8')),
    history,
  };
}

export const openingBook = () => JSON.parse(readFileSync(new URL('../public/data/openings.json', import.meta.url), 'utf8'));

export function readExpected() {
  return JSON.parse(readFileSync(new URL('esperados.json', dir), 'utf8'));
}
