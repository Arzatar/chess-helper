// "Review key moments" (public/js/review.js): which moves are key moments, whose side is yours,
// and every transition of the review, including a Retry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGame } from '../public/js/eval.js';
import {
  keyMoments, filterMoments, momentCounts, startReview, currentMoment, setFilter, retry, tryMove, verdict, hint,
  showBest, next, jump, leave, back, repeat, score, hidesEngine, acceptMove,
} from '../public/js/review.js';
import { judge } from '../public/js/practice.js';
import { loadFixture, openingBook, REFERENCE_GAMES } from './helpers.js';

const book = openingBook();
function moments(id, yours = ['w']) {
  const { game, results } = loadFixture(id);
  const info = analyzeGame(game, results, book).info;
  return { list: keyMoments({ moves: game.moves, info, yours }), info, game };
}
const brief = list => list.map(m => `${m.ply}${m.color}:${m.cls}`);

test('key moments of p2: mistakes of both players and great moves, in game order', () => {
  const { list } = moments('p2');
  assert.deepEqual(brief(list), ['8w:blunder', '9b:great', '13b:mistake', '15b:blunder', '17b:mistake', '18w:miss', '20w:blunder']);
  assert.deepEqual(list.filter(m => m.retry).map(m => m.ply), [8, 18, 20]);
  assert.deepEqual(momentCounts(list, ['w']), { total: 7, mistakes: { w: 3, b: 3 }, great: 1, mine: 3, theirs: 3 });
});

test('inaccuracies and good moves are never key moments; every mistake and great move is', () => {
  for (const id of REFERENCE_GAMES) {
    const { list, info } = moments(id);
    const expected = info.map((x, i) => [i, x?.cls]).filter(([, cls]) => ['mistake', 'miss', 'blunder', 'brilliant', 'great'].includes(cls)).map(([i]) => i);
    assert.deepEqual(list.map(m => m.ply), expected, id);
    assert.ok(list.every(m => m.cls !== 'inaccuracy'), id);
  }
});

test('an opponent\'s mistake you did not punish links to your reply', () => {
  const { list } = moments('p2');
  assert.equal(list.find(m => m.ply === 17).missedBy, 18);
  assert.equal(list.find(m => m.ply === 13).missedBy, null);
  assert.equal(list.find(m => m.ply === 8).missedBy, null, 'your own mistakes do not link');
});

test('"Only my mistakes" keeps only the mistakes you can retry', () => {
  const { list } = moments('p6');
  assert.deepEqual(brief(filterMoments(list, 'all')), ['5b:blunder', '6w:miss', '7b:blunder', '8w:great', '54w:miss']);
  assert.deepEqual(brief(filterMoments(list, 'mine')), ['6w:miss', '54w:miss']);
  // Playing Black instead, the other side's mistakes are yours
  assert.deepEqual(brief(filterMoments(moments('p6', ['b']).list, 'mine')), ['5b:blunder', '7b:blunder']);
});

test('yours: known side vs unknown side', () => {
  const known = moments('p0', ['w']).list;
  assert.ok(known.filter(m => m.color === 'w' && m.kind === 'mistake').every(m => m.mine === true && m.retry));
  assert.ok(known.filter(m => m.color === 'b').every(m => m.mine === false && !m.retry));
  const unknown = moments('p0', []).list;
  assert.ok(unknown.every(m => m.mine === null));
  // When the app cannot tell, every mistake of both sides can be retried and the counts are per color
  assert.ok(unknown.filter(m => m.kind === 'mistake').every(m => m.retry));
  assert.deepEqual(momentCounts(unknown, []), { total: 10, mistakes: { w: 4, b: 6 }, great: 0, mine: null, theirs: null });
});

test('a retry: searching → wrong → right, and the wrong move is taken back', () => {
  const { list } = moments('p6');
  let r = startReview(list, 'mine');
  const m = currentMoment(r);
  assert.equal(r.state, 'explained');
  assert.equal(m.ply, 6);
  r = retry(r);
  assert.equal(r.state, 'searching');
  assert.ok(hidesEngine(r));
  r = tryMove(r, 'a2a3');
  assert.equal(r.state, 'checking');
  assert.equal(r.attempt, 'a2a3');
  r = verdict(r, { ok: false, text: 'worse' });
  assert.equal(r.state, 'wrong');
  assert.equal(r.attempt, null, 'the wrong move is no longer on the board');
  assert.deepEqual(r.tried, ['a2a3']);
  assert.ok(hidesEngine(r));
  r = tryMove(r, m.best);
  assert.equal(r.state, 'right');
  assert.ok(!hidesEngine(r));
  assert.equal(r.outcome[6], 'foundLater');
  r = next(r);
  assert.equal(currentMoment(r).ply, 54);
  r = next(r);
  assert.equal(r.state, 'end');
  assert.deepEqual(score(r), { found: 1, total: 2 });
});

test('another move the engine accepts is right at the first try', () => {
  let r = retry(startReview(moments('p6').list, 'mine'));
  r = verdict(tryMove(r, 'h2h3'), { ok: true });
  assert.equal(r.state, 'right');
  assert.equal(r.outcome[6], 'found');
});

test('show the solution, skip, hints', () => {
  let r = retry(startReview(moments('p6').list, 'mine'));
  r = hint(hint(hint(r)));
  assert.equal(r.hints, 2, 'at most two hints');
  r = showBest(r);
  assert.equal(r.state, 'solution');
  assert.equal(r.outcome[6], 'shown');
  assert.equal(retry(r), r, 'no retry once the solution is shown');
  r = next(r); // skip the second one while it is explained
  r = next(retry(r)); // or while searching
  assert.equal(r.state, 'end');
  assert.deepEqual(score(r), { found: 0, total: 2 });
  r = repeat(r);
  assert.equal(r.state, 'explained');
  assert.equal(currentMoment(r).ply, 6);
  assert.deepEqual(r.outcome, {});
});

test('leave the review and come back', () => {
  let r = retry(startReview(moments('p6').list, 'mine'));
  r = tryMove(r, 'a2a3');
  r = leave(r);
  assert.equal(r.state, 'left');
  assert.ok(!hidesEngine(r), 'away from the review the engine is free again');
  assert.equal(verdict(r, { ok: true }), r, 'a late verdict does nothing');
  r = back(r);
  assert.equal(r.state, 'searching', 'a move being checked is asked again');
  assert.equal(currentMoment(r).ply, 6);
  r = back(leave(showBest(r)));
  assert.equal(r.state, 'solution');
  assert.equal(leave(next(next(r))).state, 'end', 'the end is not left');
});

test('opponent moments and great moves never enter a searching state', () => {
  for (const id of REFERENCE_GAMES) {
    let r = startReview(moments(id).list, 'all');
    while (r.state !== 'end') {
      const m = currentMoment(r);
      if (!m.retry) {
        assert.ok(m.mine === false || m.kind === 'great', `${id}:${m.ply}`);
        assert.equal(retry(r), r, `${id}:${m.ply}`);
        assert.equal(showBest(r), r, `${id}:${m.ply}`);
        assert.equal(tryMove(r, 'e2e4'), r, `${id}:${m.ply}`);
      }
      r = next(r);
    }
  }
});

test('changing the filter starts from the first moment of the new list', () => {
  const { list } = moments('p2');
  let r = next(next(startReview(list, 'all')));
  assert.equal(currentMoment(r).ply, 13);
  r = setFilter(r, 'mine');
  assert.equal(currentMoment(r).ply, 8);
  assert.equal(setFilter(r, 'mine'), r);
  assert.equal(setFilter(r, 'nope'), r);
});

test('a game without key moments ends at once', () => {
  const r = startReview([], 'all');
  assert.equal(r.state, 'end');
  assert.equal(currentMoment(r), null);
  assert.deepEqual(score(r), { found: 0, total: 0 });
});

test('the threshold for accepting a move is Practice\'s', () => {
  const target = { cp: 300 };
  // 6 points of winning chance below the best: accepted; clearly less: not
  assert.ok(acceptMove({ color: 'w', target, after: { cp: 260 } }).ok);
  assert.ok(!acceptMove({ color: 'w', target, after: { cp: 50 } }).ok);
  assert.ok(acceptMove({ color: 'b', target: { cp: -300 }, after: { cp: -260 } }).ok);
  // Any mate for you counts, and a move that allows a mate never does
  assert.ok(acceptMove({ color: 'w', target: { mate: 2, win: 'w' }, after: { mate: 4, win: 'w' } }).ok);
  assert.ok(!acceptMove({ color: 'w', target, after: { mate: 3, win: 'b' } }).ok);
  for (const after of [{ cp: 260 }, { cp: 150 }, { cp: 0 }]) {
    assert.equal(acceptMove({ color: 'w', target, after }).ok, judge({ kind: 'material', color: 'w', target, after }).ok);
  }
});

test('jump goes to a listed moment, and does nothing for one that is not listed', () => {
  const { list } = moments('p2');
  const r = startReview(list, 'all');
  assert.equal(currentMoment(jump(r, 18)).ply, 18);
  assert.equal(jump(r, 3), r);
  assert.equal(jump(setFilter(r, 'mine'), 17).state, 'explained');
});
