// Board accessibility (docs/design.md §9): the "Type your move" field, moves in words for the
// preview and the screen-reader announcements, and "Describe the position". Pure: it works on
// chess.js positions and the catalogs, so the Node tests use it as the page does.
import { Chess } from 'chess.js';
import { t, language } from './i18n.js';
import { LETTERS } from './notation.js';

const ROLES = { k: 'K', q: 'Q', r: 'R', b: 'B', n: 'N', p: '' };
const ORDER = ['k', 'q', 'r', 'b', 'n', 'p'];

/** The other language's letters are tried after the interface language's (R: rook or king). */
const languagesFor = lang => [lang, ...Object.keys(LETTERS).filter(l => l !== lang)];

/** Typed piece letter (either case) → English SAN letter, in one language; null if it is not one. */
function pieceFrom(ch, lang) {
  const up = ch.toUpperCase();
  const map = LETTERS[lang] || LETTERS.en;
  return Object.keys(map).find(k => map[k] === up) ?? null;
}

// Keys a legal move can be typed as: its SAN, with or without "x", its squares ("g1f3", "g1-f3")
// and, for pieces, only the piece and where it goes ("Nd2" when two knights can: then it is ambiguous)
const plain = san => san.replace(/[+#!?]/g, '');
const keysOf = m => {
  const san = plain(m.san);
  const promo = m.promotion || '';
  const keys = [san, san.replace('x', ''), san.replace('=', ''), san.replace(/[x=]/g, ''), m.from + m.to + promo, `${m.from}-${m.to}${promo}`];
  if (promo) keys.push(`${m.from}${m.to}=${promo.toUpperCase()}`);
  if (m.piece !== 'p' && !m.flags.includes('k') && !m.flags.includes('q')) keys.push(ROLES[m.piece] + m.to);
  return new Set(keys);
};

/** The text as typed, cleaned: no spaces or annotations, "0-0" and "o-o" read as castling. */
function clean(text) {
  const s = String(text ?? '').trim().replace(/\s+/g, '').replace(/[!?]+$/, '');
  const check = /[+#]$/.test(s) ? s.slice(-1) : '';
  const body = check ? s.slice(0, -1) : s;
  if (/^[o0](-?[o0]){1,2}$/i.test(body)) return { body: body.replace(/-/g, '').length === 3 ? 'O-O-O' : 'O-O', check };
  return { body, check };
}

/**
 * The typed text turned into English SAN in one language: the first letter as a piece (if it is
 * one there) and a promotion letter at the end. Returns several readings (a lowercase "b" may be the
 * b-file or a bishop) or [] when the text cannot be a move.
 */
function readings(body, lang) {
  if (body === 'O-O' || body === 'O-O-O') return [body];
  const out = [];
  const promo = body.match(/^(.*[18])=?([A-Za-z])$/);
  const tail = promo ? `=${pieceFrom(promo[2], lang) ?? '?'}` : '';
  const head = promo ? promo[1] : body;
  // As typed (a pawn move or squares like g1f3), lowercase piece letters only if not a file
  if (/^[a-h]/.test(head)) out.push(head + tail);
  const piece = pieceFrom(head[0] ?? '', lang);
  if (piece && (head[0] === head[0].toUpperCase() || !/^[a-h]/.test(head))) out.push(piece + head.slice(1) + tail);
  return out.filter(r => !r.includes('?'));
}

/**
 * Reads a typed move in the position `fen`. Accepts the letters of both languages ("Nf3", "Cf3"),
 * pawn moves ("e4", "exd5", "ed5"), castling ("O-O", "0-0"), promotions ("e8=Q", "e8D") and squares
 * ("g1f3"). The interface language is tried first, so "R" is a rook in English and a king in Spanish.
 * Returns { ok: true, move } (a chess.js verbose move) or { ok: false, error, matches? } where error
 * is 'empty', 'unknown' (not a move), 'illegal' (a move, but not legal here) or 'ambiguous'.
 */
export function parseTypedMove(text, fen, lang = language()) {
  const { body } = clean(text);
  if (!body) return { ok: false, error: 'empty' };
  const moves = new Chess(fen).moves({ verbose: true });
  let looksLikeMove = false;
  for (const l of languagesFor(lang)) {
    for (const r of readings(body, l)) {
      looksLikeMove = looksLikeMove || /^(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?-?[a-h][1-8](=[QRBN])?)$/.test(r) || /^[a-h][1-8]-?[a-h][1-8][qrbn]?$/.test(r);
      const found = moves.filter(m => { const keys = keysOf(m); return keys.has(r) || keys.has(r.replace('x', '')); });
      if (found.length === 1) return { ok: true, move: found[0] };
      if (found.length > 1) return { ok: false, error: 'ambiguous', matches: found.map(m => m.san) };
    }
  }
  return { ok: false, error: looksLikeMove ? 'illegal' : 'unknown' };
}

// "Knight" (starts a sentence); "knight" / "knights" inside one
const pieceWord = role => t(`app.access.piece.${role}`);
const pieceName = (role, plural = false) => t(`app.access.${plural ? 'many' : 'one'}.${role}`);

/**
 * A move in words, from a chess.js verbose move: "Knight from g1 to f3", "Pawn from e5 takes on d6",
 * "Castles kingside", with ", promotes to a queen" and ", check" / ", checkmate" after it.
 */
export function moveWords(move) {
  let text;
  if (move.flags?.includes('k')) text = t('app.access.castleShort');
  else if (move.flags?.includes('q')) text = t('app.access.castleLong');
  else {
    const values = { piece: pieceWord(move.piece), from: move.from, to: move.to };
    text = t(move.captured ? 'app.access.takes' : 'app.access.moves', values);
  }
  if (move.promotion) text += t('app.access.promotes', { piece: pieceName(move.promotion) });
  if (move.san?.endsWith('#')) text += t('app.access.mate');
  else if (move.san?.endsWith('+')) text += t('app.access.check');
  return text;
}

/** "Black: Knight from c6 to e5, check" (the screen-reader announcement of a move just made). */
export const moveAnnouncement = move => t('app.access.announce', { side: t(`common.${move.color === 'w' ? 'white' : 'black'}`), move: moveWords(move) });

/** "White to move." / "Black to move." */
export const turnWords = fen => t(fen.split(' ')[1] === 'w' ? 'app.access.whiteToMove' : 'app.access.blackToMove');

/**
 * "Describe the position": the pieces of each side, grouped by kind and in board order ("King g1;
 * queen d1; rooks a1, f1; pawns a2, b2"), then whose turn it is. Returns { white, black, turn }.
 */
export function describePosition(fen) {
  const board = new Chess(fen).board();
  const bySide = { w: {}, b: {} };
  // From a1 to h8, rank by rank, so the squares read in a natural order
  for (let rank = 7; rank >= 0; rank--) {
    for (const sq of board[rank]) if (sq) (bySide[sq.color][sq.type] ||= []).push(sq.square);
  }
  const side = color => {
    const groups = ORDER.filter(r => bySide[color][r]).map(r => {
      const squares = bySide[color][r];
      return t('app.access.group', { pieces: pieceName(r, squares.length > 1), squares: squares.join(', ') });
    });
    return t('app.access.side', { side: t(`common.${color === 'w' ? 'white' : 'black'}`), pieces: groups.join('; ') });
  };
  return { white: side('w'), black: side('b'), turn: turnWords(fen) };
}

/** English SAN letter of a role, for the tests and the notation. */
export const roleLetter = role => ROLES[role];
