// Position editor: builds the FEN from the board, the side to move and the castling rights,
// suggests which castling rights are possible and explains why a position cannot be played. No UI.
import { Chess } from 'chess.js';
import { t } from './i18n.js';

export const START_BOARD = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
export const EMPTY_BOARD = '8/8/8/8/8/8/8/8';

// Squares the king and rook must be on to keep each castling right
const CASTLING = {
  K: { king: ['e1', 'K'], rook: ['h1', 'R'] },
  Q: { king: ['e1', 'K'], rook: ['a1', 'R'] },
  k: { king: ['e8', 'k'], rook: ['h8', 'r'] },
  q: { king: ['e8', 'k'], rook: ['a8', 'r'] },
};

/** Board (first FEN field) → map square → piece letter ("K", "p"…). */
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

/** Castling rights possible given where kings and rooks are (e.g. "KQkq", "Kq" or ""). */
export function possibleCastling(board) {
  const map = boardMap(board);
  return Object.entries(CASTLING)
    .filter(([, { king, rook }]) => map.get(king[0]) === king[1] && map.get(rook[0]) === rook[1])
    .map(([right]) => right).join('');
}

/**
 * Builds the full FEN. castling: the wanted castling rights (impossible ones are dropped).
 * The move counter starts at 1 and there is no en passant square.
 */
export function buildFen(board, turn = 'w', castling = possibleCastling(board)) {
  const allowed = possibleCastling(board);
  const rights = [...'KQkq'].filter(r => castling.includes(r) && allowed.includes(r)).join('') || '-';
  return `${board} ${turn} ${rights} - 0 1`;
}

// A side's pieces at the start of a normal game (not counting king and pawns)
const BASE = { q: 1, r: 2, b: 2, n: 2 };
export const MAX_EXTRA = 8;

/**
 * How many "extra" pieces each side has under Stockfish's limit: it only accepts positions that
 * could come from promoting pawns, so each piece above 1 queen, 2 rooks, 2 bishops and 2 knights,
 * plus each pawn left, uses up one of the 8 possible pawns.
 * → { w: { used, pawns, counts }, b: {…} } (used ≤ MAX_EXTRA for the position to be playable).
 */
export function pieceBudget(board) {
  const result = {};
  for (const color of ['w', 'b']) {
    const counts = { q: 0, r: 0, b: 0, n: 0, p: 0 };
    for (const p of boardMap(board).values()) {
      const own = color === 'w' ? p === p.toUpperCase() : p === p.toLowerCase();
      const type = p.toLowerCase();
      if (own && type in counts) counts[type]++;
    }
    const promoted = Object.entries(BASE).reduce((sum, [type, base]) => sum + Math.max(0, counts[type] - base), 0);
    result[color] = { used: counts.p + promoted, pawns: counts.p, counts };
  }
  return result;
}

/**
 * What keeps the position from being played, as sentences in the interface language (empty list
 * if it can be played).
 */
export function positionProblems(fen) {
  const [board, turn] = fen.split(' ');
  const pieces = [...boardMap(board).entries()];
  const count = ch => pieces.filter(([, p]) => p === ch).length;
  const problems = [];
  for (const [ch, color] of [['K', 'w'], ['k', 'b']]) {
    if (count(ch) === 0) problems.push(t(`chess.position.missingKing.${color}`));
    if (count(ch) > 1) problems.push(t(`chess.position.extraKing.${color}`));
  }
  if (pieces.some(([sq, p]) => /[pP]/.test(p) && /[18]$/.test(sq))) problems.push(t('chess.position.pawnsOnEdge'));
  const budget = pieceBudget(board);
  for (const color of ['w', 'b']) {
    const { used, pawns, counts } = budget[color];
    if (used <= MAX_EXTRA) continue;
    if (pawns > MAX_EXTRA) { problems.push(t(`chess.position.tooManyPawns.${color}`, { count: pawns })); continue; }
    const extra = Object.entries(BASE).filter(([type, base]) => counts[type] > base)
      .map(([type]) => t(`chess.pieceCount.${type}`, { count: counts[type] }));
    if (pawns) extra.push(t('chess.pieceCount.p', { count: pawns }));
    problems.push(t(`chess.position.tooManyPieces.${color}`, { pieces: extra.join(', '), used }));
  }
  if (problems.length) return problems;

  // The side that is not to move cannot be in check (that position is impossible)
  const flipped = `${board} ${turn === 'w' ? 'b' : 'w'} - - 0 1`;
  try {
    if (new Chess(flipped, { skipValidation: true }).inCheck()) problems.push(t(`chess.position.checkNotToMove.${turn === 'w' ? 'w' : 'b'}`));
  } catch { /* caught by the validation below */ }
  if (problems.length) return problems;

  try {
    const chess = new Chess(fen);
    if (chess.isGameOver()) problems.push(t(chess.isCheckmate() ? 'chess.position.checkmate' : 'chess.position.gameOver'));
  } catch (err) {
    problems.push(t('chess.position.invalid', { error: err.message }));
  }
  return problems;
}

/** Reads a pasted FEN: { board, turn, castling }, or null if it cannot be read. */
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
