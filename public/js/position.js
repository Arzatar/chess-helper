// Editor de posiciones: arma el FEN a partir del tablero, el turno y los enroques, sugiere qué
// enroques son posibles y explica por qué una posición no se puede jugar. Sin interfaz.
import { Chess } from 'chess.js';

export const START_BOARD = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
export const EMPTY_BOARD = '8/8/8/8/8/8/8/8';

// Casillas que deben ocupar rey y torre para conservar cada enroque
const CASTLING = {
  K: { king: ['e1', 'K'], rook: ['h1', 'R'] },
  Q: { king: ['e1', 'K'], rook: ['a1', 'R'] },
  k: { king: ['e8', 'k'], rook: ['h8', 'r'] },
  q: { king: ['e8', 'k'], rook: ['a8', 'r'] },
};

/** Tablero (primer campo del FEN) → mapa casilla → letra de pieza ("K", "p"…). */
export function boardMap(board) {
  const map = new Map();
  board.split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += +ch;
      else { map.set(`${'abcdefgh'[f]}${8 - r}`, ch); f++; }
    }
  });
  return map;
}

/** Enroques posibles según dónde están reyes y torres (por ejemplo "KQkq", "Kq" o ""). */
export function possibleCastling(board) {
  const map = boardMap(board);
  return Object.entries(CASTLING)
    .filter(([, { king, rook }]) => map.get(king[0]) === king[1] && map.get(rook[0]) === rook[1])
    .map(([right]) => right).join('');
}

/**
 * Arma el FEN completo. castling: los enroques que se quieren (se descartan los imposibles).
 * El contador de jugadas empieza en 1 y no hay captura al paso.
 */
export function buildFen(board, turn = 'w', castling = possibleCastling(board)) {
  const allowed = possibleCastling(board);
  const rights = [...'KQkq'].filter(r => castling.includes(r) && allowed.includes(r)).join('') || '-';
  return `${board} ${turn} ${rights} - 0 1`;
}

// Piezas de un bando al empezar una partida normal (sin contar rey ni peones)
const BASE = { q: 1, r: 2, b: 2, n: 2 };
export const MAX_EXTRA = 8;
const NAMES = { q: ['dama', 'damas'], r: ['torre', 'torres'], b: ['alfil', 'alfiles'], n: ['caballo', 'caballos'], p: ['peón', 'peones'] };

/**
 * Cuántas piezas "de más" tiene cada bando según el límite de Stockfish: solo acepta posiciones
 * que podrían salir coronando peones, así que cada pieza por encima de 1 dama, 2 torres,
 * 2 alfiles y 2 caballos, más cada peón que quede, gasta uno de los 8 peones posibles.
 * → { w: { used, pawns, counts }, b: {…} } (used ≤ MAX_EXTRA para que se pueda jugar).
 */
export function pieceBudget(board) {
  const result = {};
  for (const color of ['w', 'b']) {
    const counts = { q: 0, r: 0, b: 0, n: 0, p: 0 };
    for (const p of boardMap(board).values()) {
      const own = color === 'w' ? p === p.toUpperCase() : p === p.toLowerCase();
      const t = p.toLowerCase();
      if (own && t in counts) counts[t]++;
    }
    const promoted = Object.entries(BASE).reduce((sum, [t, base]) => sum + Math.max(0, counts[t] - base), 0);
    result[color] = { used: counts.p + promoted, pawns: counts.p, counts };
  }
  return result;
}

/**
 * Problemas que impiden jugar la posición, en palabras (lista vacía si se puede jugar).
 */
export function positionProblems(fen) {
  const [board, turn] = fen.split(' ');
  const pieces = [...boardMap(board).entries()];
  const count = ch => pieces.filter(([, p]) => p === ch).length;
  const problems = [];
  for (const [ch, name] of [['K', 'blanco'], ['k', 'negro']]) {
    if (count(ch) === 0) problems.push(`Falta el rey ${name}.`);
    if (count(ch) > 1) problems.push(`Hay más de un rey ${name}.`);
  }
  if (pieces.some(([sq, p]) => /[pP]/.test(p) && /[18]$/.test(sq))) problems.push('Hay peones en la primera o la última fila.');
  const budget = pieceBudget(board);
  for (const [color, name] of [['w', 'blancas'], ['b', 'negras']]) {
    const { used, pawns, counts } = budget[color];
    if (used <= MAX_EXTRA) continue;
    if (pawns > MAX_EXTRA) { problems.push(`Las ${name} tienen ${pawns} peones; el máximo es 8.`); continue; }
    const extra = Object.entries(BASE).filter(([t, base]) => counts[t] > base)
      .map(([t]) => `${counts[t]} ${NAMES[t][counts[t] === 1 ? 0 : 1]}`);
    if (pawns) extra.push(`${pawns} ${NAMES.p[pawns === 1 ? 0 : 1]}`);
    problems.push(`Las ${name} tienen demasiadas piezas para Stockfish (${extra.join(', ')}): usan ${used} de 8 piezas extra. ` +
      'Stockfish solo acepta lo que podría salir coronando peones: además de 1 dama, 2 torres, 2 alfiles y 2 caballos, ' +
      'cada bando puede tener hasta 8 piezas más, y cada peón en el tablero resta una (por ejemplo, rey y 9 damas).');
  }
  if (problems.length) return problems;

  // El bando que no mueve no puede estar en jaque (sería una posición imposible)
  const flipped = `${board} ${turn === 'w' ? 'b' : 'w'} - - 0 1`;
  try {
    if (new Chess(flipped, { skipValidation: true }).inCheck()) {
      problems.push(`El rey ${turn === 'w' ? 'negro' : 'blanco'} está en jaque, pero le toca mover a las ${turn === 'w' ? 'blancas' : 'negras'}.`);
    }
  } catch { /* lo detecta la validación de abajo */ }
  if (problems.length) return problems;

  try {
    const chess = new Chess(fen);
    if (chess.isGameOver()) problems.push(chess.isCheckmate() ? 'La posición ya es jaque mate.' : 'La posición ya está terminada (ahogado o tablas).');
  } catch (err) {
    problems.push(`Posición no válida: ${err.message}`);
  }
  return problems;
}

/** Lee un FEN pegado: { board, turn, castling } o null si no se puede leer. */
export function parseFenParts(text) {
  const fen = text.trim().split(/\s+/);
  if (!fen[0] || fen[0].split('/').length !== 8) return null;
  try {
    new Chess(`${fen[0]} ${fen[1] || 'w'} - - 0 1`, { skipValidation: true });
  } catch {
    return null;
  }
  return { board: fen[0], turn: fen[1] === 'b' ? 'b' : 'w', castling: fen[2] && fen[2] !== '-' ? fen[2] : '' };
}
