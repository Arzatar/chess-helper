// Board accessibility (public/js/board-access.js, docs/design.md §9): the "Your move" field reads
// English and Spanish letters, resolves R by the interface language and rejects what cannot be
// played; moves and positions in words for the preview and the screen reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { parseTypedMove, moveWords, moveAnnouncement, describePosition } from '../public/js/board-access.js';
import { setLanguage } from '../public/js/i18n.js';

const START = new Chess().fen();
const san = (text, fen = START, lang = 'en') => {
  const r = parseTypedMove(text, fen, lang);
  return r.ok ? r.move.san : r.error;
};
// White: Ke1, Ra1, Rh1, Nb1, Ng1 can go to d2 / e2… (a position with castling and both kinds of R)
const CASTLE = 'r3k2r/pppq1ppp/2n2n2/3pp3/3PP3/2N2N2/PPPQ1PPP/R3K2R w KQkq - 0 8';

test('knight, pawn and castling in both languages', () => {
  assert.equal(san('Nf3'), 'Nf3');
  assert.equal(san('Cf3'), 'Nf3'); // Spanish letters typed in the English interface
  assert.equal(san('Cf3', START, 'es'), 'Nf3');
  assert.equal(san('Nf3', START, 'es'), 'Nf3'); // English letters in the Spanish interface
  assert.equal(san('nf3'), 'Nf3'); // a lowercase piece letter that is not a file
  assert.equal(san('e4'), 'e4');
  assert.equal(san('g1f3'), 'Nf3');
  assert.equal(san('g1-f3'), 'Nf3');
  assert.equal(san(' e4 '), 'e4');
  assert.equal(san('O-O', CASTLE), 'O-O');
  assert.equal(san('0-0', CASTLE), 'O-O');
  assert.equal(san('o-o-o', CASTLE), 'O-O-O');
  assert.equal(san('O-O+', CASTLE), 'O-O'); // a check sign that is not there does not matter
});

test('R is a rook in English and a king in Spanish', () => {
  // White can play both Rf1 (rook h1) … and the king can go to f1 too
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  assert.equal(san('Rf1', fen, 'en'), 'Rf1');
  assert.equal(san('Rf1', fen, 'es'), 'Kf1');
  assert.equal(san('Tf1', fen, 'es'), 'Rf1');
  assert.equal(san('Kf1', fen, 'es'), 'Kf1');
  // When the language's reading is not legal, the other language's is tried
  const onlyRook = '4k3/8/8/8/8/8/8/R5K1 w - - 0 1';
  assert.equal(san('Rb1', onlyRook, 'es'), 'Rb1');
});

test('captures, promotions and ambiguous moves', () => {
  const fen = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  assert.equal(san('exd5', fen), 'exd5');
  assert.equal(san('ed5', fen), 'exd5');
  const promo = '8/4P3/8/8/8/8/6k1/4K3 w - - 0 1';
  assert.equal(san('e8=Q', promo), 'e8=Q');
  assert.equal(san('e8Q', promo), 'e8=Q');
  assert.equal(san('e8=D', promo, 'es'), 'e8=Q');
  assert.equal(san('e8C', promo, 'es'), 'e8=N');
  assert.equal(san('e7e8q', promo), 'e8=Q');
  const twoKnights = '4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1';
  const r = parseTypedMove('Nd2', twoKnights, 'en');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'ambiguous');
  assert.deepEqual([...r.matches].sort(), ['Nbd2', 'Nfd2']);
  assert.equal(san('Nbd2', twoKnights), 'Nbd2');
  assert.equal(san('Cfd2', twoKnights, 'es'), 'Nfd2');
});

test('illegal moves and text that is not a move are rejected with a reason', () => {
  assert.equal(san('e5'), 'illegal');
  assert.equal(san('Nf6'), 'illegal');
  assert.equal(san('O-O'), 'illegal');
  assert.equal(san('Ke2'), 'illegal');
  assert.equal(san('hello'), 'unknown');
  assert.equal(san('Nf9'), 'unknown');
  assert.equal(san(''), 'empty');
  assert.equal(san('   '), 'empty');
});

test('moves in words, in each language', () => {
  const c = new Chess();
  const nf3 = c.move('Nf3');
  setLanguage('en');
  assert.equal(moveWords(nf3), 'Knight from g1 to f3');
  assert.equal(moveAnnouncement(nf3), 'White: Knight from g1 to f3.');
  setLanguage('es');
  assert.equal(moveWords(nf3), 'Caballo de g1 a f3');
  assert.equal(moveAnnouncement(nf3), 'Blancas: Caballo de g1 a f3.');
  const mate = new Chess('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1').move('Ra8#');
  assert.equal(moveWords(mate), 'Torre de a1 a a8, jaque mate');
  setLanguage('en');
  assert.equal(moveWords(mate), 'Rook from a1 to a8, checkmate');
  const takes = new Chess('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2').move('exd5');
  assert.equal(moveWords(takes), 'Pawn from e4 takes on d5');
  assert.equal(moveWords(new Chess(CASTLE).move('O-O')), 'Castles kingside');
  assert.equal(moveWords(new Chess('8/4P3/8/8/8/8/6k1/4K3 w - - 0 1').move('e8=Q')), 'Pawn from e7 to e8, promotes to queen');
});

test('describe the position: pieces of each side and whose turn it is', () => {
  setLanguage('en');
  const d = describePosition('4k3/8/8/8/8/8/PP6/R3K2R b KQ - 0 1');
  assert.equal(d.white, 'White: king e1; rooks a1, h1; pawns a2, b2.');
  assert.equal(d.black, 'Black: king e8.');
  assert.equal(d.turn, 'Black to move.');
  setLanguage('es');
  assert.equal(describePosition('4k3/8/8/8/8/8/PP6/R3K2R b KQ - 0 1').white, 'Blancas: rey e1; torres a1, h1; peones a2, b2.');
  setLanguage('en');
});
