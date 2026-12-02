// Position editor (public/js/position.js).
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardMap, possibleCastling, buildFen, positionProblems, parseFenParts, pieceBudget, START_BOARD, EMPTY_BOARD } from '../public/js/position.js';
import { createGame, addMove } from '../public/js/game.js';

test('reads the board as a map of squares', () => {
  const map = boardMap(START_BOARD);
  assert.equal(map.size, 32);
  assert.equal(map.get('e1'), 'K');
  assert.equal(map.get('d8'), 'q');
  assert.equal(boardMap(EMPTY_BOARD).size, 0);
});

test('castling rights possible given where kings and rooks are', () => {
  assert.equal(possibleCastling(START_BOARD), 'KQkq');
  assert.equal(possibleCastling('r3k3/8/8/8/8/8/8/4K2R'), 'Kq');
  assert.equal(possibleCastling('4k3/8/8/8/8/8/8/R3K2R'), 'KQ');
  assert.equal(possibleCastling('4k3/8/8/8/8/8/8/3K3R'), '', 'king not on e1');
});

test('the FEN drops impossible castling rights and keeps the chosen ones', () => {
  assert.equal(buildFen(START_BOARD, 'w'), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  assert.equal(buildFen(START_BOARD, 'b', 'Kk'), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b Kk - 0 1');
  assert.equal(buildFen('4k3/8/8/8/8/8/8/4K3', 'w', 'KQkq'), '4k3/8/8/8/8/8/8/4K3 w - - 0 1');
});

test('playable positions have no problems', () => {
  assert.deepEqual(positionProblems(buildFen(START_BOARD, 'w')), []);
  assert.deepEqual(positionProblems('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1'), []);
});

test('explains in Spanish why a position cannot be played', () => {
  setLanguage('es');
  assert.deepEqual(positionProblems(buildFen(EMPTY_BOARD, 'w')), ['Falta el rey blanco.', 'Falta el rey negro.']);
  assert.match(positionProblems('4k3/8/8/8/8/8/8/3KK3 w - - 0 1')[0], /más de un rey blanco/);
  assert.match(positionProblems('P3k3/8/8/8/8/8/8/4K3 w - - 0 1')[0], /primera o la última fila/);
  assert.match(positionProblems('4k3/pppppppp/p7/8/8/8/8/4K3 w - - 0 1')[0], /9 peones; el máximo es 8/);
  // White to move but the black king is in check
  assert.match(positionProblems('4k3/8/8/8/8/8/8/R3K3 w - - 0 1').join(), /^$/);
  assert.match(positionProblems('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1')[0], /rey negro está en jaque, pero le toca mover a las blancas/);
  assert.match(positionProblems('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')[0], /ahogado|terminada/);
  assert.match(positionProblems('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')[0], /jaque mate/);
});

test('explains in English why a position cannot be played', () => {
  setLanguage('en');
  assert.deepEqual(positionProblems(buildFen(EMPTY_BOARD, 'w')), ['The white king is missing.', 'The black king is missing.']);
  assert.equal(positionProblems('4k3/8/8/8/8/8/8/3KK3 w - - 0 1')[0], 'There is more than one white king.');
  assert.equal(positionProblems('P3k3/8/8/8/8/8/8/4K3 w - - 0 1')[0], 'There are pawns on the first or last rank.');
  assert.equal(positionProblems('4k3/pppppppp/p7/8/8/8/8/4K3 w - - 0 1')[0], 'Black has 9 pawns; the maximum is 8.');
  assert.equal(positionProblems('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1')[0], "The black king is in check, but it is White's turn to move.");
  assert.equal(positionProblems('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')[0], 'The game is already over in this position (stalemate or draw).');
  assert.equal(positionProblems('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')[0], 'The position is already checkmate.');
  assert.match(positionProblems('qqqqkqqq/qq5p/8/8/8/8/8/4K3 w - - 0 1').join(' '), /^Black has too many pieces for Stockfish \(9 queens, 1 pawn\): they use 9 of 8/);
});

// Limits checked by hand with Stockfish 19 ("Too many pieces for WHITE/BLACK")
test('extra pieces: accepts what Stockfish accepts and rejects what it does not', () => {
  setLanguage('es');
  const playable = [
    'qqqqkqqq/qq6/8/8/8/8/8/1NNNKNNN w - - 0 1',        // king and 9 queens against king and 7 knights
    'qqqqkqqq/qqrrbbnn/8/8/8/8/8/4K3 w - - 0 1',        // 16 pieces, 8 extra
    'qqqqkqqq/q6p/8/8/8/8/8/4K3 w - - 0 1',             // 7 extra queens + 1 pawn
    '4k3/p7/8/8/8/1B1B1B1B/B1B1B1B1/1B2K3 w - - 0 1',   // 10 bishops
    '4k3/8/8/8/8/8/NNNNNNNN/NN2K3 w - - 0 1',           // 10 knights
  ];
  for (const fen of playable) assert.deepEqual(positionProblems(fen), [], fen);
  const rejected = [
    ['qqqqkqqq/qqq5/8/8/8/8/8/1NNNKNNN w - - 0 1', /negras tienen demasiadas piezas.*10 damas.*9 de 8/],
    ['qqqqkqqq/qq5p/8/8/8/8/8/4K3 w - - 0 1', /negras.*9 damas, 1 peón.*9 de 8/],
    ['4k3/8/8/8/8/8/NNNNNNNN/NNN1K3 w - - 0 1', /blancas.*11 caballos/],
    ['qqqqkqqq/qqqqqqqq/8/8/8/8/8/1NNNKNNN w - - 0 1', /negras.*15 damas/],
  ];
  for (const [fen, re] of rejected) assert.match(positionProblems(fen).join(' '), re, fen);
  assert.deepEqual(pieceBudget(START_BOARD).w, { used: 8, pawns: 8, counts: { q: 1, r: 2, b: 2, n: 2, p: 8 } });
  assert.equal(pieceBudget('qqqqkqqq/qq6/8/8/8/8/8/1NNNKNNN').b.used, 8);
  assert.equal(pieceBudget('qqqqkqqq/qq6/8/8/8/8/8/1NNNKNNN').w.used, 4, '6 knights');
});

test('reading a pasted FEN', () => {
  assert.deepEqual(parseFenParts('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'),
    { board: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', turn: 'b', castling: 'KQkq' });
  assert.deepEqual(parseFenParts('4k3/8/8/8/8/8/8/4K3'), { board: '4k3/8/8/8/8/8/8/4K3', turn: 'w', castling: '' });
  assert.equal(parseFenParts('this is not a fen'), null);
  assert.equal(parseFenParts(''), null);
});

test('an editor position can start a game and be played', () => {
  const fen = buildFen('r3k2r/8/8/8/8/8/8/R3K2R', 'b');
  assert.deepEqual(positionProblems(fen), []);
  const g = createGame({ startFen: fen, source: 'custom' });
  assert.equal(addMove(g, 'e8g8').moves[0].san, 'O-O', 'the chosen castling can be played');
});
