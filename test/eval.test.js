// Game review (public/js/eval.js): categories, accuracy and opening book.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGame, winPct, formatScore, CLASSES, CLASS_ORDER } from '../public/js/eval.js';
import { REFERENCE_GAMES, loadFixture, openingBook, readExpected } from './helpers.js';

const book = openingBook();
const expected = readExpected();

// If one of these fails after an intentional, validated change to the review, regenerate the
// expected values with: node test/update-expected.mjs
for (const id of REFERENCE_GAMES) {
  test(`reference game ${id}: same categories, accuracy and opening`, () => {
    const { game, results } = loadFixture(id);
    const a = analyzeGame(game, results, book);
    assert.deepEqual(a.info.map(i => i.cls), expected[id].classes);
    assert.equal(+a.accuracy.w.toFixed(1), expected[id].accuracy.w);
    assert.equal(+a.accuracy.b.toFixed(1), expected[id].accuracy.b);
    assert.equal(a.opening, expected[id].opening);
  });
}

test('matches the marks chess.com put in its PGNs', () => {
  // p6 (Reivajlee vs broiamfabri): half-move index → chess.com category
  const p6 = analyzeGame(loadFixture('p6').game, loadFixture('p6').results, book).info.map(i => i.cls);
  assert.equal(p6[3], 'inaccuracy'); // 2...Ne4
  assert.equal(p6[5], 'blunder');    // 3...d5
  assert.equal(p6[6], 'miss');       // 4.Bd3
  assert.equal(p6[7], 'blunder');    // 4...Ng5
  assert.equal(p6[8], 'great');      // 5.Bxg5
  assert.equal(p6[54], 'miss');      // 28.Rxa8
  // p0 (Reivajlee vs Sven): White's three misses
  const p0 = analyzeGame(loadFixture('p0').game, loadFixture('p0').results, book).info.map(i => i.cls);
  for (const i of [10, 54, 60]) assert.equal(p0[i], 'miss', `half-move ${i}`);
  assert.equal(p0[0], 'book'); // 1.e4
});

test('the book ends at the first move that is not theory', () => {
  const { game, results } = loadFixture('p0'); // 1.e4 Na6: Na6 is dubious and ends the book
  const cls = analyzeGame(game, results, book).info.map(i => i.cls);
  assert.equal(cls[0], 'book');
  assert.notEqual(cls[1], 'book');
  assert.ok(!cls.slice(2).includes('book'));
});

test('without an opening book no move is marked Book', () => {
  const { game, results } = loadFixture('p6');
  assert.ok(!analyzeGame(game, results, null).info.some(i => i.cls === 'book'));
});

test('with partial results only moves with an evaluation before and after are classified', () => {
  const { game, results } = loadFixture('p6');
  const partial = results.map((r, i) => (i <= 10 ? r : undefined));
  const info = analyzeGame(game, partial, book).info;
  assert.equal(info.filter(Boolean).length, 10);
  assert.equal(info[10], undefined);
});

test('the Elo changes accuracy but not the categories', () => {
  const { game, results } = loadFixture('p6');
  const withElo = analyzeGame(game, results, book);
  const withoutElo = analyzeGame({ ...game, ratings: {} }, results, book);
  assert.deepEqual(withElo.info.map(i => i.cls), withoutElo.info.map(i => i.cls));
  assert.notEqual(withElo.accuracy.w, withoutElo.accuracy.w);
});

test('win probability and evaluation format in both languages', () => {
  assert.equal(winPct({ cp: 0 }), 50);
  assert.ok(Math.abs(winPct({ cp: 300 }) + winPct({ cp: -300 }) - 100) < 1e-9);
  assert.equal(winPct({ mate: 3, win: 'w' }), 100);
  assert.equal(winPct({ mate: 3, win: 'b' }), 0);
  setLanguage('en');
  assert.equal(formatScore({ cp: 123 }), '+1.23');
  assert.equal(formatScore({ cp: -50 }, 1), '−0.5');
  setLanguage('es');
  assert.equal(formatScore({ cp: 123 }), '+1,23');
  assert.equal(formatScore({ cp: -50 }, 1), '−0,5');
  assert.equal(formatScore({ mate: 2, win: 'b' }), '−M2');
  assert.equal(formatScore({ mate: 0, win: 'w' }), '1-0');
});

test('the 10 categories have a color, and a name and verb in the current language', () => {
  assert.equal(CLASS_ORDER.length, 10);
  const names = {
    en: ['Brilliant', 'Great', 'Best', 'Excellent', 'Good', 'Book', 'Inaccuracy', 'Mistake', 'Miss', 'Blunder'],
    es: ['Brillante', 'Genial', 'Mejor', 'Excelente', 'Bien', 'Libro', 'Imprecisión', 'Error', 'Omisión', 'Error grave'],
  };
  for (const lang of ['en', 'es']) {
    setLanguage(lang);
    assert.deepEqual(CLASS_ORDER.map(c => CLASSES[c].label), names[lang], lang);
    for (const c of CLASS_ORDER) assert.ok(CLASSES[c].verb && /^#[0-9a-f]{6}$/.test(CLASSES[c].color), `${lang} ${c}`);
  }
  setLanguage('en');
  assert.equal(CLASSES.blunder.verb, 'is a blunder');
  setLanguage('es');
  assert.equal(CLASSES.blunder.verb, 'es un error grave');
  assert.equal(CLASSES.great.verb, 'es genial (la única buena)');
});
