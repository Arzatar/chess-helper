// "Practica tus errores" (public/js/practica.js): qué posiciones se vuelven ejercicio, cómo se juzga
// una jugada y en qué orden salen.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { analyzeGame, winPct } from '../public/js/eval.js';
import {
  exercisesFrom, dedupe, kindOf, quickGain, judge, statusOf, recordAttempt, countStatus, pickNext, KINDS, MAX_MATE, MIN_WIN,
} from '../public/js/practice.js';
import { loadFixture, openingBook, REFERENCE_GAMES } from './helpers.js';

// These checks use the Spanish texts (until the tests cover both languages)
setLanguage('es');

const book = openingBook();
function exercises(id, colors = ['w', 'b']) {
  const { game, results } = loadFixture(id);
  const info = analyzeGame(game, results, book).info;
  return exercisesFrom({ gameId: id, startFen: game.startFen, moves: game.moves, results, info, colors });
}

test('el mate desaprovechado de 28.Rxa8 es un ejercicio de mate en 1', () => {
  const ex = exercises('p6').find(e => e.ply === 54);
  assert.ok(ex, 'hay ejercicio en la jugada 28 de las blancas');
  assert.equal(ex.kind, 'mate');
  assert.equal(ex.mateIn, 1);
  assert.equal(ex.bestSan, 'R1e7#');
  assert.equal(ex.playedSan, 'Rxa8');
  assert.equal(ex.moveNumber, 28);
  assert.equal(ex.id, 'p6:54');
});

test('todos los ejercicios son posiciones válidas con una solución legal del bando que mueve', () => {
  let total = 0;
  for (const id of REFERENCE_GAMES) {
    for (const ex of exercises(id)) {
      total++;
      const c = new Chess(ex.fen);
      assert.equal(c.turn(), ex.color, ex.id);
      assert.ok(c.moves({ verbose: true }).some(m => m.from + m.to + (m.promotion || '') === ex.best), ex.id);
      assert.ok(KINDS[ex.kind], ex.id);
      assert.notEqual(ex.best, ex.played);
      assert.ok(['miss', 'mistake', 'blunder'].includes(ex.cls));
      if (ex.kind === 'mate') assert.ok(ex.mateIn >= 1 && ex.mateIn <= MAX_MATE);
      else assert.ok((ex.color === 'w' ? winPct(ex.score) : 100 - winPct(ex.score)) >= MIN_WIN, `${ex.id}: no viene de una posición ya perdida`);
    }
  }
  assert.ok(total >= 10, `salen ejercicios de las partidas de referencia (${total})`);
});

test('solo salen las jugadas del bando que llevabas tú', () => {
  const all = exercises('p1');
  const white = exercises('p1', ['w']);
  assert.ok(white.length > 0 && white.length < all.length);
  assert.ok(white.every(e => e.color === 'w'));
});

test('tipo de ejercicio según lo que hacía la mejor jugada', () => {
  assert.equal(kindOf('da mate en 2: 1.Qh7+ Kf8 2.Qh8#', { mate: 2, win: 'w' }, 'w'), 'mate');
  assert.equal(kindOf('da mate en 9', { mate: 9, win: 'w' }, 'w'), null); // demasiado largo
  assert.equal(kindOf('captura el caballo de e5, que estaba sin defensa, y queda con un caballo de ventaja', { cp: 300 }, 'w'), 'material');
  assert.equal(kindOf('gana un alfil: 22.Be5 Qd3 23.Bxd6', { cp: 300 }, 'w'), 'material');
  assert.equal(kindOf('ataca a la vez el rey y la dama (con jaque)', { cp: 500 }, 'w'), 'fork');
  assert.equal(kindOf('pone a salvo la dama de d1, que estaba amenazada', { cp: 0 }, 'w'), 'save');
  assert.equal(kindOf('evita el mate (tu posición queda en −1,2)', { cp: -120 }, 'b'), 'defend');
  assert.equal(kindOf('resiste más: el mate llega en 3 en vez de 1', { mate: 3, win: 'w' }, 'b'), null);
  assert.equal(kindOf(null, { cp: 50 }, 'w'), null);
});

test('ganar material tiene que verse en pocas jugadas', () => {
  // Bxe5 se come un caballo suelto
  assert.equal(quickGain('4k3/8/8/4n3/8/8/1B6/4K3 w - - 0 1', ['b2e5', 'e8d7'], 'w'), 3);
  // Captura que se devuelve: no gana nada
  assert.equal(quickGain('4k3/8/3p4/4n3/8/8/1B6/4K3 w - - 0 1', ['b2e5', 'd6e5'], 'w'), 0);
});

test('los repetidos se quitan', () => {
  const ex = exercises('p6');
  assert.equal(dedupe([...ex, ...ex.map(e => ({ ...e, id: `otra:${e.ply}` }))]).length, dedupe(ex).length);
});

test('juzgar una jugada distinta a la de Stockfish', () => {
  // Mate en 2: otra jugada que mantiene el mate en 1 sirve; una que lo alarga, no
  assert.deepEqual(judge({ kind: 'mate', color: 'w', n: 2, after: { mate: -1, win: 'w' } }), { ok: true, remaining: 1 });
  assert.match(judge({ kind: 'mate', color: 'w', n: 2, after: { mate: -3, win: 'w' } }).text, /tarda más \(en 4 en vez de 2\)/);
  assert.equal(judge({ kind: 'mate', color: 'w', n: 2, after: { cp: 900 } }).text, 'Con esa jugada sigues ganando, pero ya no hay mate.');
  assert.equal(judge({ kind: 'mate', color: 'w', n: 2, after: { cp: 30 } }).text, 'Con esa jugada ya no hay mate (igualdad).');
  // Con negras, la ventaja se cuenta desde su lado: +9 de las negras es "sigues ganando"
  assert.equal(judge({ kind: 'mate', color: 'b', n: 2, after: { cp: -900 } }).text, 'Con esa jugada sigues ganando, pero ya no hay mate.');
  // Ganar material: vale si queda casi igual de bien
  assert.equal(judge({ kind: 'material', color: 'b', target: { cp: -400 }, after: { cp: -380 } }).ok, true);
  const bad = judge({ kind: 'material', color: 'b', target: { cp: -400 }, after: { cp: -40 } });
  assert.equal(bad.ok, false);
  assert.equal(bad.text, 'Con esa jugada: igualdad (+0,4). Con la mejor: tienes ventaja clara (+4,0).');
  // Una jugada que da mate siempre sirve
  assert.equal(judge({ kind: 'save', color: 'w', target: { cp: 100 }, after: { mate: -2, win: 'w' } }).ok, true);
  assert.equal(judge({ kind: 'save', color: 'w', target: { cp: 100 }, after: null }).ok, false);
  // Permitir un mate nunca sirve, aunque la posición ya fuera mala
  assert.deepEqual(judge({ kind: 'defend', color: 'b', target: { cp: 940 }, after: { mate: 4, win: 'w' } }), { ok: false, text: 'Con esa jugada el rival te puede dar mate.' });
});

test('progreso: los fallados vuelven primero y los resueltos al final', () => {
  const list = ['a', 'b', 'c', 'd'].map(id => ({ id, kind: id === 'd' ? 'mate' : 'material' }));
  let p = {};
  p = recordAttempt(p, 'a', true, 1);   // resuelto a la primera
  p = recordAttempt(p, 'b', false, 2);  // fallado
  assert.equal(statusOf(p.a), 'solved');
  assert.equal(statusOf(p.b), 'review');
  assert.equal(statusOf(p.c), 'new');
  assert.equal(statusOf(recordAttempt(p, 'a', true, 3).a), 'mastered');
  assert.equal(statusOf(recordAttempt(p, 'a', false, 3).a), 'review'); // fallar uno resuelto lo vuelve a repaso
  assert.deepEqual(countStatus(list, p), { total: 4, new: 2, review: 1, solved: 1, mastered: 0 });

  const first = () => 0;
  assert.equal(pickNext(list, p, { random: first }).id, 'b');                  // primero el fallado
  assert.equal(pickNext(list, p, { exclude: 'b', random: first }).id, 'c');    // luego uno nuevo
  assert.equal(pickNext(list, p, { group: 'mate' }).id, 'd');                  // filtro por tipo
  const done = ['b', 'c', 'd'].reduce((acc, id, i) => recordAttempt(acc, id, true, 10 + i), p);
  assert.equal(pickNext(list, done).id, 'a');                                  // el resuelto hace más tiempo
  assert.equal(pickNext([], {}), null);
  assert.equal(pickNext(list.slice(0, 1), {}, { exclude: 'a' }).id, 'a');      // si es el único, se repite
});
