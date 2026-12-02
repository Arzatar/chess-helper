// "Practice your mistakes" (public/js/practice.js): which positions become exercises, how a move
// is judged and in what order they come up.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { analyzeGame, winPct } from '../public/js/eval.js';
import {
  exercisesFrom, dedupe, kindOf, quickGain, judge, scoreText, statusOf, recordAttempt, countStatus, pickNext, KINDS, MAX_MATE, MIN_WIN,
  INTERVALS, MASTERED, dayKey, addDays, daysBetween, isDue, migrateProgress, nextReview, inGroup,
  convertFrom, convertBotElo, judgeConvert, CONVERT_MIN, CONVERT_MOVES, CONVERT_DROP,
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

// ---------------------------------------------------------------- Spaced repetition (Phase 5)
// Simulated dates: local noon of a day, so the day never depends on the time zone
const at = (y, m, d) => new Date(y, m - 1, d, 12).getTime();

test('schedule: each success moves up a level (1 day → 3 → 7 → 14 → 30) and the last one is mastered', () => {
  let p = {}, now = at(2026, 1, 1);
  const seen = [];
  for (let i = 0; i < 6; i++) {
    p = recordAttempt(p, 'a', true, now);
    seen.push([p.a.level, p.a.due, statusOf(p.a)]);
    assert.equal(isDue(p.a, dayKey(now)), false, 'not due on the day it was solved');
    now = at(...p.a.due.split('-').map(Number)); // practiced again on its day
    assert.equal(isDue(p.a, dayKey(now)), true, 'due on its day');
  }
  assert.deepEqual(seen, [
    [1, '2026-01-02', 'solved'],
    [2, '2026-01-05', 'solved'],
    [3, '2026-01-12', 'solved'],
    [4, '2026-01-26', 'solved'],
    [5, '2026-02-25', 'mastered'],
    [5, '2026-03-27', 'mastered'], // mastered ones still come back a month later
  ]);
  assert.deepEqual(INTERVALS, [1, 3, 7, 14, 30]);
  assert.equal(MASTERED, 5);
  assert.equal(p.a.tries, 6);
});

test('schedule: a failure sends it back to the start, due again the same day', () => {
  let p = {};
  for (const d of [1, 2, 5]) p = recordAttempt(p, 'a', true, at(2026, 3, d));
  assert.equal(p.a.level, 3);
  p = recordAttempt(p, 'a', false, at(2026, 3, 12));
  assert.deepEqual({ level: p.a.level, due: p.a.due, status: statusOf(p.a) }, { level: 0, due: '2026-03-12', status: 'review' });
  assert.equal(isDue(p.a, '2026-03-12'), true);
  p = recordAttempt(p, 'a', true, at(2026, 3, 12));
  assert.deepEqual([p.a.level, p.a.due], [1, '2026-03-13'], 'and climbs again from level 1');
});

test('schedule: days across months, years and daylight-saving changes', () => {
  assert.equal(addDays('2026-01-30', 3), '2026-02-02');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-03-28', 1), '2026-03-29'); // the clocks change in Europe that night
  assert.equal(daysBetween('2026-03-28', '2026-04-04'), 7);
  assert.equal(dayKey(at(2026, 10, 25)), '2026-10-25');
});

test('migration: old progress is kept, solved ones at level 1 and failed ones due today', () => {
  const old = {
    a: { tries: 3, streak: 2, last: at(2026, 5, 10) }, // "mastered" before: 2 in a row
    b: { tries: 1, streak: 1, last: at(2026, 5, 11) },
    c: { tries: 2, streak: 0, last: at(2026, 5, 9) },
    d: { level: 4, due: '2026-06-01', tries: 5, last: at(2026, 5, 18) }, // already migrated
  };
  const p = migrateProgress(old);
  assert.deepEqual(p.a, { level: 1, due: '2026-05-11', tries: 3, last: at(2026, 5, 10) });
  assert.deepEqual(p.b, { level: 1, due: '2026-05-12', tries: 1, last: at(2026, 5, 11) });
  assert.deepEqual(p.c, { level: 0, due: '2026-05-09', tries: 2, last: at(2026, 5, 9) });
  assert.deepEqual(p.d, old.d);
  assert.deepEqual(Object.keys(p), ['a', 'b', 'c', 'd'], 'nothing is lost');
  // Opened a few days later, everything tried before is due
  const list = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, kind: 'material' }));
  assert.deepEqual(countStatus(list, p, '2026-05-20'), { total: 5, new: 1, review: 1, solved: 3, mastered: 0, due: 3 });
  // The old form is also understood without migrating first
  assert.equal(statusOf(old.c), 'review');
  assert.equal(isDue(old.b, '2026-05-12'), true);
  assert.equal(recordAttempt(old, 'b', true, at(2026, 5, 12)).b.level, 2);
});

test('order: the ones due today first (the longest-waiting first), then new ones, then nothing', () => {
  const list = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, kind: id === 'e' ? 'mate' : 'material' }));
  let p = {};
  p = recordAttempt(p, 'a', true, at(2026, 4, 1));   // due 04-02
  p = recordAttempt(p, 'b', false, at(2026, 4, 3));  // due 04-03 (failed)
  p = recordAttempt(p, 'c', true, at(2026, 4, 3));   // due 04-04
  const first = () => 0;
  const on = today => ({ today, random: first });
  assert.equal(pickNext(list, p, on('2026-04-03')).id, 'a', 'overdue since yesterday');
  assert.equal(pickNext(list, p, { ...on('2026-04-03'), exclude: 'a' }).id, 'b');
  assert.equal(pickNext(list.filter(x => x.id !== 'b'), p, { ...on('2026-04-03'), exclude: 'a' }).id, 'd', 'then a new one');
  assert.equal(pickNext(list, p, { ...on('2026-04-03'), group: 'mate' }).id, 'e', 'filter by kind');
  const done = ['a', 'b', 'd', 'e'].reduce((acc, id) => recordAttempt(acc, id, true, at(2026, 4, 3)), p);
  assert.equal(pickNext(list, done, on('2026-04-03')), null, 'nothing left today');
  assert.deepEqual(nextReview(list, done, { today: '2026-04-03' }), { due: '2026-04-04', count: 4 });
  assert.equal(pickNext(list, done, { ...on('2026-04-03'), ahead: true }).id, 'b', '"Keep practicing": the soonest one');
  assert.deepEqual(countStatus(list, done, '2026-04-03'), { total: 5, new: 0, review: 0, solved: 5, mastered: 0, due: 0 });
  assert.equal(pickNext([], {}), null);
  assert.equal(pickNext(list.slice(0, 1), {}, { exclude: 'a' }).id, 'a', 'if it is the only one, it repeats');
});

// ---------------------------------------------------------------- Convert advantages (Phase 5)
const RESULTS = { p0: '1-0', p1: '0-1', p2: '0-1', p3: '1-0', p5: '0-1', p6: '1-0' };
function converts(id, colors = ['w', 'b'], result = RESULTS[id]) {
  const { game, results } = loadFixture(id);
  return convertFrom({ gameId: id, startFen: game.startFen, moves: game.moves, results, colors, result, ratings: game.ratings });
}

test('convert advantages: the fixtures positions where the side that did not win was winning', () => {
  const all = REFERENCE_GAMES.flatMap(id => converts(id).map(x => [x.id, x.color, x.moveNumber]));
  assert.deepEqual(all, [['p1:c46', 'w', 24], ['p3:c19', 'b', 10], ['p5:c72', 'w', 37]]);
  for (const id of REFERENCE_GAMES) {
    const { results } = loadFixture(id);
    for (const ex of converts(id)) {
      const c = new Chess(ex.fen);
      assert.equal(c.turn(), ex.color, ex.id);
      assert.equal(ex.kind, 'convert');
      assert.ok(inGroup(ex, 'convert') && inGroup(ex, 'all') && !inGroup(ex, 'material'));
      const cp = results[ex.ply].score.cp;
      assert.ok((ex.color === 'w' ? cp : -cp) >= CONVERT_MIN, `${ex.id}: winning at the start`);
      // It is the last such position: later on it was never winning again with your turn
      for (let i = ex.ply + 1; i < results.length; i++) {
        const s = results[i]?.score;
        if (i % 2 === ex.ply % 2 && s?.cp != null) assert.ok((ex.color === 'w' ? s.cp : -s.cp) < CONVERT_MIN, `${ex.id}: ${i}`);
      }
    }
  }
  assert.deepEqual(converts('p5', ['b']), [], 'only for the side you played');
  assert.deepEqual(converts('p1', ['b']), [], 'not when you won');
  assert.deepEqual(converts('p1', ['w'], null), [], 'not from unfinished games');
  assert.equal(converts('p1', ['w'], '1/2-1/2')[0].id, 'p1:c46', 'a draw counts as not winning');
});

test('convert advantages: the bot plays at your opponent\'s level, never below 1000', () => {
  assert.equal(converts('p1')[0].botElo, 1000);       // the opponent had 337
  assert.equal(convertBotElo(1650), 1650);
  assert.equal(convertBotElo(NaN), 1350);
  assert.equal(convertBotElo(undefined), 1350);
  assert.equal(convertBotElo(3200), 'max');
});

test('convert advantages: passed after keeping the advantage, failed when it slips or allows mate', () => {
  setLanguage('en');
  const start = { cp: 500 }; // White is winning (+5)
  assert.equal(judgeConvert({ color: 'w', start, after: { cp: 420 }, done: 3 }).state, 'going');
  assert.equal(judgeConvert({ color: 'w', start, after: { cp: 420 }, done: CONVERT_MOVES }).state, 'passed');
  assert.equal(judgeConvert({ color: 'w', start, after: { mate: 4, win: 'w' }, done: 2 }).state, 'going', 'a mate for you keeps it');
  const slipped = judgeConvert({ color: 'w', start, after: { cp: 150 }, done: 2 });
  assert.equal(slipped.state, 'failed');
  assert.equal(slipped.text, 'With that move: you are slightly better (+1.5). At the start: you are winning (+5.0).');
  assert.equal(judgeConvert({ color: 'w', start, after: { mate: 3, win: 'b' }, done: 1 }).text, 'With that move your opponent can mate you.');
  // Black's side, and the limit in winning chance (15 points below the start)
  const black = { cp: -400 };
  assert.equal(judgeConvert({ color: 'b', start: black, after: { cp: -260 }, done: 1 }).state, 'going');
  assert.equal(judgeConvert({ color: 'b', start: black, after: { cp: -150 }, done: 1 }).state, 'failed');
  assert.equal(CONVERT_DROP, 15);
  setLanguage('es');
  assert.equal(judgeConvert({ color: 'w', start, after: { cp: 150 }, done: 2 }).text, 'Con esa jugada: estás algo mejor (+1,5). Al empezar: vas ganando (+5,0).');
  setLanguage('en');
});
