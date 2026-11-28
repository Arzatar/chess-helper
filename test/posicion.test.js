// Editor de posiciones (public/js/posicion.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardMap, possibleCastling, buildFen, positionProblems, parseFenParts, pieceBudget, START_BOARD, EMPTY_BOARD } from '../public/js/posicion.js';
import { createGame, addMove } from '../public/js/partida.js';

test('lee el tablero como mapa de casillas', () => {
  const map = boardMap(START_BOARD);
  assert.equal(map.size, 32);
  assert.equal(map.get('e1'), 'K');
  assert.equal(map.get('d8'), 'q');
  assert.equal(boardMap(EMPTY_BOARD).size, 0);
});

test('enroques posibles según dónde están reyes y torres', () => {
  assert.equal(possibleCastling(START_BOARD), 'KQkq');
  assert.equal(possibleCastling('r3k3/8/8/8/8/8/8/4K2R'), 'Kq');
  assert.equal(possibleCastling('4k3/8/8/8/8/8/8/R3K2R'), 'KQ');
  assert.equal(possibleCastling('4k3/8/8/8/8/8/8/3K3R'), '', 'rey fuera de e1');
});

test('el FEN descarta enroques imposibles y respeta los elegidos', () => {
  assert.equal(buildFen(START_BOARD, 'w'), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  assert.equal(buildFen(START_BOARD, 'b', 'Kk'), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b Kk - 0 1');
  assert.equal(buildFen('4k3/8/8/8/8/8/8/4K3', 'w', 'KQkq'), '4k3/8/8/8/8/8/8/4K3 w - - 0 1');
});

test('posiciones jugables no tienen problemas', () => {
  assert.deepEqual(positionProblems(buildFen(START_BOARD, 'w')), []);
  assert.deepEqual(positionProblems('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1'), []);
});

test('explica por qué una posición no se puede jugar', () => {
  assert.deepEqual(positionProblems(buildFen(EMPTY_BOARD, 'w')), ['Falta el rey blanco.', 'Falta el rey negro.']);
  assert.match(positionProblems('4k3/8/8/8/8/8/8/3KK3 w - - 0 1')[0], /más de un rey blanco/);
  assert.match(positionProblems('P3k3/8/8/8/8/8/8/4K3 w - - 0 1')[0], /primera o la última fila/);
  assert.match(positionProblems('4k3/pppppppp/p7/8/8/8/8/4K3 w - - 0 1')[0], /9 peones; el máximo es 8/);
  // Le toca a las blancas pero el rey negro está en jaque
  assert.match(positionProblems('4k3/8/8/8/8/8/8/R3K3 w - - 0 1').join(), /^$/);
  assert.match(positionProblems('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1')[0], /rey negro está en jaque, pero le toca mover a las blancas/);
  assert.match(positionProblems('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')[0], /ahogado|terminada/);
  assert.match(positionProblems('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')[0], /jaque mate/);
});

// Límites comprobados a mano con Stockfish 19 ("Too many pieces for WHITE/BLACK")
test('piezas extra: acepta lo que Stockfish acepta y rechaza lo que no', () => {
  const playable = [
    'qqqqkqqq/qq6/8/8/8/8/8/1NNNKNNN w - - 0 1',        // rey y 9 damas contra rey y 7 caballos
    'qqqqkqqq/qqrrbbnn/8/8/8/8/8/4K3 w - - 0 1',        // 16 piezas, 8 extra
    'qqqqkqqq/q6p/8/8/8/8/8/4K3 w - - 0 1',             // 7 damas extra + 1 peón
    '4k3/p7/8/8/8/1B1B1B1B/B1B1B1B1/1B2K3 w - - 0 1',   // 10 alfiles
    '4k3/8/8/8/8/8/NNNNNNNN/NN2K3 w - - 0 1',           // 10 caballos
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
  assert.equal(pieceBudget('qqqqkqqq/qq6/8/8/8/8/8/1NNNKNNN').w.used, 4, '6 caballos');
});

test('leer un FEN pegado', () => {
  assert.deepEqual(parseFenParts('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'),
    { board: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', turn: 'b', castling: 'KQkq' });
  assert.deepEqual(parseFenParts('4k3/8/8/8/8/8/8/4K3'), { board: '4k3/8/8/8/8/8/8/4K3', turn: 'w', castling: '' });
  assert.equal(parseFenParts('esto no es un fen'), null);
  assert.equal(parseFenParts(''), null);
});

test('una posición del editor sirve para empezar una partida y jugarla', () => {
  const fen = buildFen('r3k2r/8/8/8/8/8/8/R3K2R', 'b');
  assert.deepEqual(positionProblems(fen), []);
  const g = createGame({ startFen: fen, source: 'custom' });
  assert.equal(addMove(g, 'e8g8').moves[0].san, 'O-O', 'el enroque elegido se puede jugar');
});
