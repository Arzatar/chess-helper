// "Practice your mistakes": exercises taken from your analyzed games. No UI, so it can be tested.
// An exercise is a position where it was your turn, there was something concrete to find (a mate,
// material to win, a piece to save, a mate to stop) and something else was played.
import { Chess } from 'chess.js';
import { winPct } from './eval.js';
import { explainMove } from './explain.js';
import { advantageWords, formatEvalFor } from './format.js';
import { t } from './i18n.js';

const mates = (score, color) => score?.mate != null && score.win === color;
const mateIn = score => Math.abs(score.mate);
const other = c => (c === 'w' ? 'b' : 'w');
/** Win probability (0–100) from `color`'s side. */
const winFor = (score, color) => (color === 'w' ? winPct(score) : 100 - winPct(score));

export const MAX_MATE = 5; // longer mates are not asked as exercises
export const MIN_WIN = 15; // minimum win probability (with the best move) for an exercise to be worth it

/** Exercise kinds: filter group and the first hint (in the interface language). */
export const KINDS = {
  mate: { group: 'mate', hint: n => t('practice.hint.mate', { n }) },
  material: { group: 'material', hint: () => t('practice.hint.material') },
  fork: { group: 'material', hint: () => t('practice.hint.fork') },
  save: { group: 'defend', hint: () => t('practice.hint.save') },
  defend: { group: 'defend', hint: () => t('practice.hint.defend') },
};
export const GROUPS = ['all', 'mate', 'material', 'defend'];

// What the best move achieved (explain.js's `betterKind`, the same in every language) → exercise
// kind. 'mate' comes from the score instead; 'resist' (only delays a mate) is not an exercise.
const BETTER_KINDS = { fork: 'fork', material: 'material', save: 'save', defend: 'defend' };

/**
 * Exercise kind from what the best move did (null if there is nothing concrete to look for).
 * betterKind: 'mate' | 'fork' | 'material' | 'save' | 'defend' | 'resist' | null (explain.js).
 */
export function kindOf(betterKind, beforeScore, color) {
  if (mates(beforeScore, color)) return mateIn(beforeScore) <= MAX_MATE ? 'mate' : null;
  return BETTER_KINDS[betterKind] ?? null;
}

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function balance(chess, color) {
  let s = 0;
  for (const row of chess.board()) for (const p of row) if (p) s += (p.color === color ? 1 : -1) * VALUE[p.type];
  return s;
}

/**
 * Material that `color` wins following the line `pv` in its first `plies` moves (counting only
 * once the opponent has replied, so a capture that is given back does not count).
 */
export function quickGain(fen, pv, color, plies = 4) {
  const c = new Chess(fen);
  const start = balance(c, color);
  let best = -Infinity;
  for (let k = 0; k < Math.min(plies, pv.length); k++) {
    try { c.move({ from: pv[k].slice(0, 2), to: pv[k].slice(2, 4), promotion: pv[k][4] }); } catch { break; }
    if (c.turn() === color || k === pv.length - 1) best = Math.max(best, balance(c, color) - start);
  }
  return best === -Infinity ? 0 : best;
}

/**
 * Exercises from an analyzed game.
 * moves: moves as replay() gives them ({ san, uci, color, fen }); results: analysis per position;
 * info: classification from analyzeGame; colors: the sides you played.
 * `bad` and `better` are explain.js texts in the current interface language.
 */
export function exercisesFrom({ gameId, startFen, moves, results, info, colors }) {
  const out = [];
  moves.forEach((m, i) => {
    if (!colors.includes(m.color)) return;
    const cls = info[i]?.cls;
    const before = results[i], after = results[i + 1];
    if (!['miss', 'mistake', 'blunder'].includes(cls) || !before?.best || !after || before.best === m.uci) return;
    const fen = i === 0 ? startFen : moves[i - 1].fen;
    const why = explainMove({ fenBefore: fen, uci: m.uci, color: m.color, cls, before, after });
    const kind = kindOf(why.betterKind, before.score, m.color);
    if (!kind) return;
    // If you were already lost whatever you played, there is nothing useful to practice
    if (kind !== 'mate' && winFor(before.score, m.color) < MIN_WIN) return;
    // Winning material has to show within a few moves; otherwise it is too far-fetched as an exercise
    if ((kind === 'material' || kind === 'fork') && quickGain(fen, before.pv?.length ? before.pv : [before.best], m.color) < 2) return;
    const c = new Chess(fen);
    let bestSan;
    try { bestSan = c.move({ from: before.best.slice(0, 2), to: before.best.slice(2, 4), promotion: before.best[4] }).san; } catch { return; }
    out.push({
      id: `${gameId}:${i}`, gameId, ply: i, fen, color: m.color, kind,
      mateIn: kind === 'mate' ? mateIn(before.score) : null,
      best: before.best, bestSan, pv: before.pv?.length ? before.pv : [before.best], score: before.score,
      played: m.uci, playedSan: m.san, cls, bad: why.bad || null, better: why.better || null,
      moveNumber: +fen.split(' ')[5] || 1,
    });
  });
  return out;
}

/** Removes duplicates (the same position with the same solution in several games). */
export function dedupe(list) {
  const seen = new Set();
  return list.filter(ex => {
    const key = `${ex.fen.split(' ').slice(0, 4).join(' ')} ${ex.best}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Is the move good enough? It is judged with Stockfish's evaluation after it (`after`).
 * kind 'mate': there must still be a mate, in `n − 1` or fewer. Others: the advantage cannot end
 * up more than `tolerance` probability points below the one the best move left (`target`).
 * Returns { ok, remaining (mates), text (why it does not work, in the interface language) }.
 */
export function judge({ kind, color, n = null, target, after, tolerance = 6 }) {
  if (!after) return { ok: false, text: t('practice.judge.unchecked') };
  if (kind === 'mate') {
    if (mates(after, color)) {
      const remaining = mateIn(after);
      if (remaining <= n - 1) return { ok: true, remaining };
      return { ok: false, text: t('practice.judge.slowerMate', { moves: remaining + 1, n }) };
    }
    return {
      ok: false,
      text: winFor(after, color) >= 70 ? t('practice.judge.noMateStillWinning')
        : t('practice.judge.noMate', { advantage: advantageWords(after, color) }),
    };
  }
  if (mates(after, color)) return { ok: true };
  if (mates(after, other(color)) && !mates(target, other(color))) return { ok: false, text: t('practice.judge.allowsMate') };
  const have = winFor(after, color), want = winFor(target, color);
  if (have >= want - tolerance) return { ok: true };
  return {
    ok: false,
    text: t('practice.judge.worse', {
      played: advantageWords(after, color), playedScore: scoreText(after, color),
      best: advantageWords(target, color), bestScore: scoreText(target, color),
    }),
  };
}

/** Evaluation from your side, for display: "+2.4", "−0.8", "mate for you", "mate against you". */
export function scoreText(score, color) {
  if (!score) return '?';
  if (score.mate != null) return t(score.win === color ? 'practice.score.mateFor' : 'practice.score.mateAgainst');
  return formatEvalFor(score, color);
}

// ------------------------------------------------------------------ Progress and review

/** Status of an exercise: 'new' | 'review' (failed last time) | 'solved' | 'mastered' (2 in a row at the first try). */
export function statusOf(p) {
  if (!p) return 'new';
  if (!p.streak) return 'review';
  return p.streak >= 2 ? 'mastered' : 'solved';
}

/** Records an attempt. firstTry: solved without a wrong move and without seeing the solution. */
export function recordAttempt(progress, id, firstTry, now = Date.now()) {
  const p = progress[id] || { tries: 0, streak: 0 };
  return { ...progress, [id]: { tries: p.tries + 1, streak: firstTry ? p.streak + 1 : 0, last: now } };
}

/** How many there are of each status: { total, new, review, solved, mastered }. */
export function countStatus(list, progress) {
  const c = { total: list.length, new: 0, review: 0, solved: 0, mastered: 0 };
  for (const ex of list) c[statusOf(progress[ex.id])]++;
  return c;
}

export const inGroup = (ex, group) => group === 'all' || KINDS[ex.kind]?.group === group;

/**
 * Next exercise: first the failed ones (oldest first), then the new ones (at random), then the
 * solved ones and finally the mastered ones (those not seen for the longest time).
 */
export function pickNext(list, progress, { group = 'all', exclude = null, random = Math.random } = {}) {
  let pool = list.filter(ex => inGroup(ex, group));
  if (pool.length > 1) pool = pool.filter(ex => ex.id !== exclude);
  if (!pool.length) return null;
  const by = s => pool.filter(ex => statusOf(progress[ex.id]) === s);
  const oldest = arr => arr.sort((a, b) => (progress[a.id]?.last || 0) - (progress[b.id]?.last || 0))[0];
  const review = by('review');
  if (review.length) return oldest(review);
  const fresh = by('new');
  if (fresh.length) return fresh[Math.floor(random() * fresh.length)];
  return oldest(by('solved')) || oldest(by('mastered'));
}

export { other as opponent };
