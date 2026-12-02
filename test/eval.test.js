// Revisión de partidas (public/js/eval.js): categorías, precisión y libro de aperturas.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGame, winPct, formatScore, CLASSES, CLASS_ORDER } from '../public/js/eval.js';
import { REFERENCE_GAMES, loadFixture, openingBook, readExpected } from './helpers.js';

// These checks use the Spanish texts (until the tests cover both languages)
setLanguage('es');

const book = openingBook();
const expected = readExpected();

// Si alguno de estos falla tras un cambio intencional y validado de la revisión, se regeneran
// los esperados con: node test/update-expected.mjs
for (const id of REFERENCE_GAMES) {
  test(`partida de referencia ${id}: mismas categorías, precisión y apertura`, () => {
    const { game, results } = loadFixture(id);
    const a = analyzeGame(game, results, book);
    assert.deepEqual(a.info.map(i => i.cls), expected[id].classes);
    assert.equal(+a.accuracy.w.toFixed(1), expected[id].accuracy.w);
    assert.equal(+a.accuracy.b.toFixed(1), expected[id].accuracy.b);
    assert.equal(a.opening, expected[id].opening);
  });
}

test('coincide con las marcas que chess.com puso en sus PGN', () => {
  // p6 (Reivajlee vs broiamfabri): índice de media jugada → categoría de chess.com
  const p6 = analyzeGame(loadFixture('p6').game, loadFixture('p6').results, book).info.map(i => i.cls);
  assert.equal(p6[3], 'inaccuracy'); // 2...Ne4
  assert.equal(p6[5], 'blunder');    // 3...d5
  assert.equal(p6[6], 'miss');       // 4.Bd3
  assert.equal(p6[7], 'blunder');    // 4...Ng5
  assert.equal(p6[8], 'great');      // 5.Bxg5
  assert.equal(p6[54], 'miss');      // 28.Rxa8
  // p0 (Reivajlee vs Sven): las tres omisiones de las blancas
  const p0 = analyzeGame(loadFixture('p0').game, loadFixture('p0').results, book).info.map(i => i.cls);
  for (const i of [10, 54, 60]) assert.equal(p0[i], 'miss', `media jugada ${i}`);
  assert.equal(p0[0], 'book'); // 1.e4
});

test('el libro termina en la primera jugada que no es teoría', () => {
  const { game, results } = loadFixture('p0'); // 1.e4 Na6: Na6 es dudosa y corta el libro
  const cls = analyzeGame(game, results, book).info.map(i => i.cls);
  assert.equal(cls[0], 'book');
  assert.notEqual(cls[1], 'book');
  assert.ok(!cls.slice(2).includes('book'));
});

test('sin libro de aperturas no marca jugadas como Libro', () => {
  const { game, results } = loadFixture('p6');
  assert.ok(!analyzeGame(game, results, null).info.some(i => i.cls === 'book'));
});

test('con resultados parciales clasifica solo lo que tiene antes y después', () => {
  const { game, results } = loadFixture('p6');
  const partial = results.map((r, i) => (i <= 10 ? r : undefined));
  const info = analyzeGame(game, partial, book).info;
  assert.equal(info.filter(Boolean).length, 10);
  assert.equal(info[10], undefined);
});

test('el Elo cambia la precisión pero no las categorías', () => {
  const { game, results } = loadFixture('p6');
  const withElo = analyzeGame(game, results, book);
  const withoutElo = analyzeGame({ ...game, ratings: {} }, results, book);
  assert.deepEqual(withElo.info.map(i => i.cls), withoutElo.info.map(i => i.cls));
  assert.notEqual(withElo.accuracy.w, withoutElo.accuracy.w);
});

test('probabilidad de ganar y formato de evaluaciones', () => {
  assert.equal(winPct({ cp: 0 }), 50);
  assert.ok(Math.abs(winPct({ cp: 300 }) + winPct({ cp: -300 }) - 100) < 1e-9);
  assert.equal(winPct({ mate: 3, win: 'w' }), 100);
  assert.equal(winPct({ mate: 3, win: 'b' }), 0);
  assert.equal(formatScore({ cp: 123 }), '+1,23');
  assert.equal(formatScore({ cp: -50 }, 1), '−0,5');
  assert.equal(formatScore({ mate: 2, win: 'b' }), '−M2');
  assert.equal(formatScore({ mate: 0, win: 'w' }), '1-0');
});

test('las 10 categorías existen y tienen etiqueta y color', () => {
  assert.equal(CLASS_ORDER.length, 10);
  for (const c of CLASS_ORDER) assert.ok(CLASSES[c].label && CLASSES[c].color, c);
});
