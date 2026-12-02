// "Review key moments" (design.md §5.3): a guided walk through the important moves of a game, of
// both players, in game order. Your own mistakes can be retried; the opponent's mistakes and the
// great moves of either side are only explained. No UI and no engine here, so it can be tested:
// app.js draws each state and asks the engine to check a move.
import { judge } from './practice.js';

/** Categories that are key moments. Inaccuracies are not (too many, and they distract). */
export const MISTAKES = ['mistake', 'miss', 'blunder'];
export const GREAT = ['brilliant', 'great'];
export const FILTERS = ['all', 'mine'];

/**
 * Key moments of an analyzed game, in game order.
 * moves: [{ color, uci }] (replay()); info: analyzeGame's per-move classification; yours: the
 * sides you played ([] when the app cannot tell: then every mistake can be retried).
 * Each moment: { ply (index of the move), color, cls, kind: 'mistake' | 'great',
 * mine: true | false | null (unknown), retry, best, missedBy (ply of your reply that did not
 * punish an opponent's mistake, or null) }.
 */
export function keyMoments({ moves, info, yours = [] }) {
  const known = yours.length > 0;
  const out = [];
  moves.forEach((m, i) => {
    const cls = info[i]?.cls;
    const kind = MISTAKES.includes(cls) ? 'mistake' : GREAT.includes(cls) ? 'great' : null;
    if (!kind) return;
    const mine = known ? yours.includes(m.color) : null;
    const nextMiss = info[i + 1]?.cls === 'miss' && moves[i + 1] && (!known || yours.includes(moves[i + 1].color));
    out.push({
      ply: i, color: m.color, cls, kind, mine,
      retry: kind === 'mistake' && mine !== false && !!info[i]?.best && info[i].best !== m.uci,
      best: info[i]?.best ?? null,
      missedBy: kind === 'mistake' && mine !== true && nextMiss ? i + 1 : null,
    });
  });
  return out;
}

/** The moments a filter shows: 'all', or 'mine' (only the mistakes you can retry). */
export const filterMoments = (moments, filter) => (filter === 'mine' ? moments.filter(m => m.retry) : moments);

/**
 * Breakdown for the compact summary: { total, mistakes: { w, b }, mine, theirs, great }.
 * mine/theirs are null when the app cannot tell which side is yours (texts then say White/Black).
 */
export function momentCounts(moments, yours = []) {
  const known = yours.length > 0;
  const mistakes = { w: 0, b: 0 };
  let great = 0;
  for (const m of moments) {
    if (m.kind === 'great') great++;
    else mistakes[m.color]++;
  }
  const mine = known ? yours.reduce((s, c) => s + mistakes[c], 0) : null;
  return { total: moments.length, mistakes, great, mine, theirs: known ? mistakes.w + mistakes.b - mine : null };
}

// ------------------------------------------------------------------ States
// explained → (retry) searching → (move) checking → wrong ⟲ searching… → right
//           → (show best) solution;   any → (next / skip) the next moment's explained, or end;
// any → (leave) left → (back) where it was;   end → (repeat) the first moment.
// Opponent's mistakes and great moves only have explained (the best move is shown at once).

const at = (r, index) => (index < r.list.length
  ? { ...r, index, state: 'explained', attempt: null, tried: [], hints: 0 }
  : { ...r, index: r.list.length, state: 'end', attempt: null, tried: [], hints: 0 });

/** Starts a review over `moments` (from keyMoments) with a filter. */
export function startReview(moments, filter = 'all') {
  return at({ moments, filter, list: filterMoments(moments, filter), outcome: {}, resume: null }, 0);
}

/** The moment on screen (null at the end). */
export const currentMoment = r => (r.state === 'end' ? null : r.list[r.index] ?? null);

/** Changes the filter: starts again from the first moment of the new list, keeping what you found. */
export function setFilter(r, filter) {
  if (!FILTERS.includes(filter) || filter === r.filter) return r;
  return at({ ...r, filter, list: filterMoments(r.moments, filter), resume: null }, 0);
}

/** Retry: only your own mistakes, from their explanation. */
export function retry(r) {
  const m = currentMoment(r);
  if (!m?.retry || r.state !== 'explained') return r;
  return { ...r, state: 'searching', attempt: null, tried: [] };
}

/**
 * A move tried while searching. The engine's best move is right at once; any other one has to be
 * checked by the engine first (state 'checking', with the move in `attempt`).
 */
export function tryMove(r, uci) {
  const m = currentMoment(r);
  if (!m || !['searching', 'wrong'].includes(r.state)) return r;
  if (uci === m.best) return right({ ...r, attempt: uci });
  return { ...r, state: 'checking', attempt: uci };
}

function right(r) {
  const m = currentMoment(r);
  const first = !r.tried.length && r.hints < 2;
  const outcome = r.outcome[m.ply] === 'shown' ? r.outcome : { ...r.outcome, [m.ply]: first ? 'found' : 'foundLater' };
  return { ...r, state: 'right', outcome };
}

/**
 * The engine's verdict on the move being checked ({ ok, text } from acceptMove). A wrong move is
 * taken back from the board: `attempt` is cleared and the move is only kept in `tried`.
 */
export function verdict(r, v) {
  if (r.state !== 'checking') return r;
  if (v?.ok) return right(r);
  return { ...r, state: 'wrong', tried: [...r.tried, r.attempt], attempt: null, why: v?.text ?? null };
}

/** A hint while searching (1: what to look for, 2: which piece). */
export function hint(r) {
  if (!['searching', 'wrong'].includes(r.state)) return r;
  return { ...r, hints: Math.min(2, r.hints + 1) };
}

/** Show best: gives up the retry and shows the engine's move. */
export function showBest(r) {
  const m = currentMoment(r);
  if (!m?.retry || !['explained', 'searching', 'wrong'].includes(r.state)) return r;
  const outcome = r.outcome[m.ply] ? r.outcome : { ...r.outcome, [m.ply]: 'shown' };
  return { ...r, state: 'solution', attempt: null, outcome };
}

/** Next (also Skip): the next moment, or the end. */
export function next(r) {
  if (r.state === 'end' || r.state === 'checking') return r;
  return at({ ...r, resume: null }, r.index + 1);
}

/** Goes straight to the moment of move `ply` (e.g. your reply that missed a chance), if it is listed. */
export function jump(r, ply) {
  const index = r.list.findIndex(m => m.ply === ply);
  return index < 0 ? r : at({ ...r, resume: null }, index);
}

/** The user went elsewhere in the game (arrows, move list, chart): the review waits. */
export function leave(r) {
  if (r.state === 'left' || r.state === 'end') return r;
  const resume = r.state === 'checking' || r.state === 'wrong' ? 'searching' : r.state;
  return { ...r, state: 'left', resume, attempt: resume === 'right' ? r.attempt : null };
}

/** Back to the review: the same moment, in the state it was in. */
export function back(r) {
  if (r.state !== 'left') return r;
  return { ...r, state: r.resume || 'explained', resume: null };
}

/** Repeat from the first moment (the found count starts again). */
export const repeat = r => at({ ...r, outcome: {}, resume: null }, 0);

/**
 * End summary: how many of your mistakes you found ({ found, total }); `total` counts the
 * moments you could retry in the current list.
 */
export function score(r) {
  const retryable = r.list.filter(m => m.retry);
  return { found: retryable.filter(m => ['found', 'foundLater'].includes(r.outcome[m.ply])).length, total: retryable.length };
}

/** Does the board hide the engine (bar, arrows, lines)? While you look for the move. */
export const hidesEngine = r => !!r && ['searching', 'checking', 'wrong'].includes(r.state);

/**
 * Is the move you tried good enough? The same rule as Practice (practice.js `judge`): any move
 * that leaves you almost as well off as the best one is accepted, not only the engine's.
 * color: your side; target: the score with the best move (the position before); after: the
 * score after your move.
 */
export const acceptMove = ({ color, target, after }) => judge({ kind: 'review', color, target, after });
