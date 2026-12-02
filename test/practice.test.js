// "Practice your mistakes" (public/js/practice.js): which positions become exercises, how a move
// is judged and in what order they come up.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { analyzeGame, winPct } from '../public/js/eval.js';
import {
  exercisesFrom, dedupe, kindOf, quickGain, judge, scoreText, statusOf, recordAttempt, countStatus, pickNext, KINDS, MAX_MATE, MIN_WIN,
} from '../public/js/practice.js';
import { loadFixture, openingBook, REFERENCE_GAMES } from './helpers.js';

const book = openingBook();
function exercises(id, colors = ['w', 'b']) {
  const { game, results } = loadFixture(id);
  const info = analyzeGame(game, results, book).info;
  return exercisesFrom({ gameId: id, startFen: game.startFen, moves: game.moves, results, info, colors });
}

test('the missed mate of 28.Rxa8 is a mate-in-1 exercise', () => {
  const ex = exercises('p6').find(e => e.ply === 54);
  assert.ok(ex, 'there is an exercise at White\'s move 28');
  assert.equal(ex.kind, 'mate');
  assert.equal(ex.mateIn, 1);
  assert.equal(ex.bestSan, 'R1e7#');
  assert.equal(ex.playedSan, 'Rxa8');
  assert.equal(ex.moveNumber, 28);
  assert.equal(ex.id, 'p6:54');
});

test('every exercise is a valid position with a legal solution for the side to move', () => {
  for (const lang of ['en', 'es']) {
    setLanguage(lang);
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
        else assert.ok((ex.color === 'w' ? winPct(ex.score) : 100 - winPct(ex.score)) >= MIN_WIN, `${ex.id}: does not come from an already lost position`);
      }
    }
    assert.ok(total >= 10, `${lang}: the reference games give exercises (${total})`);
  }
});

test('only the moves of the side you played come up', () => {
  const all = exercises('p1');
  const white = exercises('p1', ['w']);
  assert.ok(white.length > 0 && white.length < all.length);
  assert.ok(white.every(e => e.color === 'w'));
});

test('exercise kind from what the best move did (explain.js codes, the same in every language)', () => {
  assert.equal(kindOf('mate', { mate: 2, win: 'w' }, 'w'), 'mate');
  assert.equal(kindOf(null, { mate: 2, win: 'w' }, 'w'), 'mate', 'mate comes from the score');
  assert.equal(kindOf('mate', { mate: 9, win: 'w' }, 'w'), null); // too long
  assert.equal(kindOf('material', { cp: 300 }, 'w'), 'material');
  assert.equal(kindOf('fork', { cp: 500 }, 'w'), 'fork');
  assert.equal(kindOf('save', { cp: 0 }, 'w'), 'save');
  assert.equal(kindOf('defend', { cp: -120 }, 'b'), 'defend');
  assert.equal(kindOf('resist', { mate: 3, win: 'w' }, 'b'), null); // only delays the mate
  assert.equal(kindOf(null, { cp: 50 }, 'w'), null);
});

test('the same exercises come out in both languages', () => {
  const pick = () => REFERENCE_GAMES.flatMap(id => exercises(id)).map(e => `${e.id} ${e.kind} ${e.best}`);
  setLanguage('en');
  const en = pick();
  setLanguage('es');
  assert.deepEqual(pick(), en);
});

test('the first hint of each kind, in both languages', () => {
  setLanguage('en');
  assert.equal(KINDS.mate.hint(2), 'There is mate in 2. Start with the moves that give check.');
  assert.equal(KINDS.save.hint(), 'One of your pieces is under attack: move it to safety.');
  setLanguage('es');
  assert.equal(KINDS.mate.hint(2), 'Hay mate en 2. Empieza por las jugadas que dan jaque.');
  assert.equal(KINDS.fork.hint(), 'Hay un ataque doble: una pieza tuya puede atacar dos cosas a la vez.');
  assert.equal(KINDS.defend.hint(), 'El rival te amenaza con mate: encuentra la defensa.');
});

test('winning material has to show within a few moves', () => {
  // Bxe5 takes an undefended knight
  assert.equal(quickGain('4k3/8/8/4n3/8/8/1B6/4K3 w - - 0 1', ['b2e5', 'e8d7'], 'w'), 3);
  // A capture that is given back: wins nothing
  assert.equal(quickGain('4k3/8/3p4/4n3/8/8/1B6/4K3 w - - 0 1', ['b2e5', 'd6e5'], 'w'), 0);
});

test('duplicates are removed', () => {
  const ex = exercises('p6');
  assert.equal(dedupe([...ex, ...ex.map(e => ({ ...e, id: `other:${e.ply}` }))]).length, dedupe(ex).length);
});

test('judging a move other than Stockfish\'s (results do not depend on the language)', () => {
  // Mate in 2: another move that keeps mate in 1 works; one that delays it does not
  assert.deepEqual(judge({ kind: 'mate', color: 'w', n: 2, after: { mate: -1, win: 'w' } }), { ok: true, remaining: 1 });
  // Winning material: fine if it stays almost as good
  assert.equal(judge({ kind: 'material', color: 'b', target: { cp: -400 }, after: { cp: -380 } }).ok, true);
  assert.equal(judge({ kind: 'material', color: 'b', target: { cp: -400 }, after: { cp: -40 } }).ok, false);
  // A move that mates always works
  assert.equal(judge({ kind: 'save', color: 'w', target: { cp: 100 }, after: { mate: -2, win: 'w' } }).ok, true);
  assert.equal(judge({ kind: 'save', color: 'w', target: { cp: 100 }, after: null }).ok, false);
});

test('why a move does not work, from the player\'s side, in English', () => {
  setLanguage('en');
  assert.equal(judge({ kind: 'mate', color: 'w', n: 2, after: { mate: -3, win: 'w' } }).text,
    'There is still mate, but it takes longer (in 4 instead of 2). There is a faster one.');
  assert.equal(judge({ kind: 'mate', color: 'w', n: 2, after: { cp: 900 } }).text, 'With that move you are still winning, but there is no mate anymore.');
  assert.equal(judge({ kind: 'mate', color: 'w', n: 2, after: { cp: 30 } }).text, 'With that move there is no mate anymore (equal position).');
  // With Black, the advantage is counted from Black's side: +9 for Black is "still winning"
  assert.equal(judge({ kind: 'mate', color: 'b', n: 2, after: { cp: -900 } }).text, 'With that move you are still winning, but there is no mate anymore.');
  assert.equal(judge({ kind: 'material', color: 'b', target: { cp: -400 }, after: { cp: -40 } }).text,
    'With that move: equal position (+0.4). With the best: you have a clear advantage (+4.0).');
  // Allowing a mate never works, even if the position was already bad
  assert.deepEqual(judge({ kind: 'defend', color: 'b', target: { cp: 940 }, after: { mate: 4, win: 'w' } }),
    { ok: false, text: 'With that move your opponent can mate you.' });
  assert.equal(judge({ kind: 'save', color: 'w', target: { cp: 100 }, after: null }).text, 'The move could not be checked.');
  assert.equal(scoreText({ mate: 2, win: 'w' }, 'w'), 'mate for you');
  assert.equal(scoreText({ mate: 2, win: 'w' }, 'b'), 'mate against you');
});

test('why a move does not work, from the player\'s side, in Spanish', () => {
  setLanguage('es');
  assert.match(judge({ kind: 'mate', color: 'w', n: 2, after: { mate: -3, win: 'w' } }).text, /tarda más \(en 4 en vez de 2\)/);
  assert.equal(judge({ kind: 'mate', color: 'w', n: 2, after: { cp: 900 } }).text, 'Con esa jugada sigues ganando, pero ya no hay mate.');
  assert.equal(judge({ kind: 'mate', color: 'w', n: 2, after: { cp: 30 } }).text, 'Con esa jugada ya no hay mate (igualdad).');
  assert.equal(judge({ kind: 'mate', color: 'b', n: 2, after: { cp: -900 } }).text, 'Con esa jugada sigues ganando, pero ya no hay mate.');
  assert.equal(judge({ kind: 'material', color: 'b', target: { cp: -400 }, after: { cp: -40 } }).text,
    'Con esa jugada: igualdad (+0,4). Con la mejor: tienes ventaja clara (+4,0).');
  assert.deepEqual(judge({ kind: 'defend', color: 'b', target: { cp: 940 }, after: { mate: 4, win: 'w' } }),
    { ok: false, text: 'Con esa jugada el rival te puede dar mate.' });
  assert.equal(judge({ kind: 'save', color: 'w', target: { cp: 100 }, after: null }).text, 'No se pudo comprobar la jugada.');
  assert.equal(scoreText({ mate: 2, win: 'w' }, 'w'), 'mate a tu favor');
  assert.equal(scoreText({ mate: 2, win: 'w' }, 'b'), 'mate en contra');
});

test('progress: failed ones come back first and solved ones last', () => {
  const list = ['a', 'b', 'c', 'd'].map(id => ({ id, kind: id === 'd' ? 'mate' : 'material' }));
  let p = {};
  p = recordAttempt(p, 'a', true, 1);   // solved at the first try
  p = recordAttempt(p, 'b', false, 2);  // failed
  assert.equal(statusOf(p.a), 'solved');
  assert.equal(statusOf(p.b), 'review');
  assert.equal(statusOf(p.c), 'new');
  assert.equal(statusOf(recordAttempt(p, 'a', true, 3).a), 'mastered');
  assert.equal(statusOf(recordAttempt(p, 'a', false, 3).a), 'review'); // failing a solved one sends it back to review
  assert.deepEqual(countStatus(list, p), { total: 4, new: 2, review: 1, solved: 1, mastered: 0 });

  const first = () => 0;
  assert.equal(pickNext(list, p, { random: first }).id, 'b');                  // the failed one first
  assert.equal(pickNext(list, p, { exclude: 'b', random: first }).id, 'c');    // then a new one
  assert.equal(pickNext(list, p, { group: 'mate' }).id, 'd');                  // filter by kind
  const done = ['b', 'c', 'd'].reduce((acc, id, i) => recordAttempt(acc, id, true, 10 + i), p);
  assert.equal(pickNext(list, done).id, 'a');                                  // the one solved longest ago
  assert.equal(pickNext([], {}), null);
  assert.equal(pickNext(list.slice(0, 1), {}, { exclude: 'a' }).id, 'a');      // if it is the only one, it repeats
});
