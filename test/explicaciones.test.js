// Explicaciones de jugadas (public/js/explain.js) sobre jugadas reales de las partidas de referencia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGame } from '../public/js/eval.js';
import { explainMove } from '../public/js/explain.js';
import { loadFixture, openingBook } from './helpers.js';

const book = openingBook();
function explain(id, ply) {
  const { game, results, history } = loadFixture(id);
  const info = analyzeGame(game, results, book).info;
  const m = game.moves[ply];
  return explainMove({ fenBefore: history[ply].before, uci: m.uci, color: m.color, cls: info[ply].cls, before: results[ply], after: results[ply + 1] });
}

test('pieza que queda sin defensa (4...Ng5)', () => {
  assert.match(explain('p6', 7).bad, /^Dejas el caballo de g5 sin defensa/);
});

test('mate desaprovechado y la jugada que lo daba (28.Rxa8)', () => {
  const e = explain('p6', 54);
  assert.equal(e.bad, 'Dejas escapar un mate en 1.');
  assert.match(e.better, /^da mate en 1: 28\.R1e7#/);
});

test('jugada Genial: qué consigue (5.Bxg5)', () => {
  assert.match(explain('p6', 8).good, /^captura el caballo de g5, que estaba sin defensa, y gana un caballo/);
});

test('permitir un mate (20.d3, 21.Bxf6) y qué hacía la mejor', () => {
  assert.match(explain('p1', 38).bad, /^Permite mate en 7: 20\.\.\.Bb4\+/);
  const e = explain('p1', 40);
  assert.match(e.bad, /^Permite mate en 4:/);
  assert.match(e.better, /^gana la dama: 21\.Qd2/);
});

test('acelerar un mate que ya venía se explica comparando las distancias', () => {
  const e = explain('p0', 79); // 40...Kh5
  assert.match(e.bad, /^Ya recibías mate, pero esta jugada lo acelera: mate en 1/);
  assert.equal(e.better, 'resiste más: el mate llega en 3 en vez de 1');
});

test('el material se resume en limpio (los cambios se cancelan)', () => {
  // 2...exd4 gana un peón aunque en la línea se cambian alfil por caballo
  assert.match(explain('p5', 3).better, /queda con un peón de ventaja/);
});

test('las jugadas normales no llevan explicación', () => {
  const e = explain('p6', 0); // 1.e4 (Libro)
  assert.deepEqual(e, {});
});

test('sin datos del motor no explica nada ni falla', () => {
  assert.deepEqual(explainMove({ fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', uci: 'e2e4', color: 'w', cls: 'blunder' }), {});
});
