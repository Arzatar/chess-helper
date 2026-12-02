// Explicaciones de jugadas (public/js/explain.js) sobre jugadas reales de las partidas de referencia.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGame } from '../public/js/eval.js';
import { explainMove } from '../public/js/explain.js';
import { loadFixture, openingBook } from './helpers.js';

// These checks use the Spanish texts (until the tests cover both languages)
setLanguage('es');

const book = openingBook();
function explain(id, ply) {
  const { game, results, history } = loadFixture(id);
  const info = analyzeGame(game, results, book).info;
  const m = game.moves[ply];
  return explainMove({ fenBefore: history[ply].before, uci: m.uci, color: m.color, cls: info[ply].cls, before: results[ply], after: results[ply + 1] });
}

// Error típico de partidas ganadas contra bots: ahogar al rey en vez de darle mate
test('ahogado: explica por qué son tablas y cuál era el mate', () => {
  const e = explainMove({
    fenBefore: 'k7/8/1K6/8/8/8/8/2Q5 w - - 0 1', uci: 'c1c7', color: 'w', cls: 'blunder',
    before: { score: { mate: 1, win: 'w' }, best: 'c1c8', pv: ['c1c8'] },
    after: { score: { cp: 0 }, pv: [] },
  });
  assert.match(e.bad, /^Ahogas al rey negro: no está en jaque pero no tiene ninguna jugada legal, así que la partida termina en tablas, y tenías mate en 1\./);
  assert.match(e.bad, /revisa que el rey rival siga teniendo alguna casilla libre/);
  assert.match(e.better, /da mate en 1/);
  // Con las negras y ventaja sin mate a la vista
  const n = explainMove({
    fenBefore: '8/8/8/8/8/1k6/8/K1q5 b - - 0 1', uci: 'c1c2', color: 'b', cls: 'blunder',
    before: { score: { cp: -900 }, best: 'c1b1', pv: [] }, after: { score: { cp: 0 }, pv: [] },
  });
  assert.match(n.bad, /^Ahogas al rey blanco: .* ibas ganando \(\+9,0\)/);
});

test('jugada que deja sin material para dar mate', () => {
  // Bxh6 deja rey y alfil contra rey: tablas
  const e = explainMove({
    fenBefore: '7k/8/7p/8/8/8/8/K1B5 w - - 0 1', uci: 'c1h6', color: 'w', cls: 'blunder',
    before: { score: { cp: 300 }, best: 'a1b2', pv: [] }, after: { score: { cp: 0 }, pv: [] },
  });
  assert.equal(e.bad, 'Después de esta jugada ningún bando tiene piezas para dar mate: la partida termina en tablas, y ibas ganando (+3,0).');
  // Una jugada floja que no termina la partida no habla de tablas
  const other = explainMove({
    fenBefore: '7k/8/7p/8/8/8/8/K1B5 w - - 0 1', uci: 'a1b1', color: 'w', cls: 'inaccuracy',
    before: { score: { cp: 300 }, best: 'a1b2', pv: [] }, after: { score: { cp: 150 }, pv: [] },
  });
  assert.ok(!/tablas|Ahogas/.test(other.bad || ''));
});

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

test('las explicaciones usan las contracciones "del" y "al"', () => {
  let checked = 0;
  for (const id of ['p0', 'p1', 'p2', 'p3', 'p5', 'p6']) {
    const { game } = loadFixture(id);
    game.moves.forEach((_, ply) => {
      const e = explain(id, ply);
      for (const text of Object.values(e)) {
        if (!text) continue;
        checked++;
        assert.ok(!/\bde el\b|\ba el\b/i.test(text), `${id} jugada ${ply}: ${text}`);
      }
    });
  }
  assert.ok(checked > 20, `se revisaron ${checked} explicaciones`);
});
