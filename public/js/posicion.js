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
  for (const [color, name, isOwn] of [['w', 'blancas', p => p === p.toUpperCase()], ['b', 'negras', p => p === p.toLowerCase()]]) {
    const own = pieces.filter(([, p]) => isOwn(p));
    if (own.filter(([, p]) => /[pP]/.test(p)).length > 8) problems.push(`Las ${name} tienen más de 8 peones.`);
    if (own.length > 16) problems.push(`Las ${name} tienen más de 16 piezas.`);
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
