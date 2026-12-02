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
  convert: { group: 'convert', hint: () => t('practice.hint.convert') },
};
export const GROUPS = ['all', 'mate', 'material', 'defend', 'convert'];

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

/** Removes duplicates (the same position with the same solution and the same task in several games). */
export function dedupe(list) {
  const seen = new Set();
  return list.filter(ex => {
    const key = `${ex.fen.split(' ').slice(0, 4).join(' ')} ${ex.best} ${ex.kind === 'convert' ? 'convert' : ''}`;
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

// ------------------------------------------------------------------ Convert advantages
// Positions from your games where you were winning (+3 or more, design.md §7.6 "winning") and did
// not win. The exercise is played from there against a bot: it is passed by winning or by keeping
// the advantage for CONVERT_MOVES of your moves; it is failed when Stockfish sees that a move let a
// large part of it slip (more than CONVERT_DROP points of winning chance below the start).

export const CONVERT_MIN = 300;   // centipawns from your side to count as "winning"
export const CONVERT_MOVES = 10;  // your moves to keep the advantage
export const CONVERT_DROP = 15;   // winning-chance points you may give away from the start

const advantageOf = (score, color) => (score?.mate != null
  ? (score.win === color ? Infinity : -Infinity)
  : score?.cp == null ? -Infinity : color === 'w' ? score.cp : -score.cp);

/**
 * Strength of the bot that defends in "Convert advantages": your opponent's rating in that game, but
 * never below 1000 (weaker bots give pieces back and there is nothing left to learn); 1350
 * (Intermediate) when it is not known; full Stockfish for ratings above what it can imitate.
 */
export function convertBotElo(rating) {
  if (!(rating > 0)) return 1350;
  if (rating >= 2850) return 'max';
  return Math.max(1000, Math.round(rating));
}

/**
 * "Convert advantages" exercises of a game: for each side you played that did not win a finished
 * game, the last position where it was your turn and you were winning (the moment it started to
 * slip away). result: '1-0' | '0-1' | '1/2-1/2' (unfinished games give none). ratings: { w, b }.
 */
export function convertFrom({ gameId, startFen, moves, results, colors, result, ratings = {} }) {
  if (!['1-0', '0-1', '1/2-1/2'].includes(result)) return [];
  const out = [];
  for (const color of colors) {
    if (result === (color === 'w' ? '1-0' : '0-1')) continue;
    let i = moves.length - 1;
    while (i >= 0 && !(moves[i].color === color && advantageOf(results[i]?.score, color) >= CONVERT_MIN)) i--;
    if (i < 0) continue;
    const fen = i === 0 ? startFen : moves[i - 1].fen;
    const before = results[i];
    out.push({
      id: `${gameId}:c${i}`, gameId, ply: i, fen, color, kind: 'convert', mateIn: null,
      best: before.best || null, bestSan: null, pv: before.pv?.length ? before.pv : before.best ? [before.best] : [],
      score: before.score, played: moves[i].uci, playedSan: moves[i].san, cls: null, bad: null, better: null,
      result, botElo: convertBotElo(ratings[other(color)]), moveNumber: +fen.split(' ')[5] || 1,
    });
  }
  return out;
}

/**
 * Checks one of your moves in "Convert advantages". start: the evaluation at the start of the
 * exercise; after: Stockfish's evaluation after your move; done: how many of your moves were played.
 * Returns { state: 'going' | 'passed' | 'failed', text (failed: why, in the interface language) }.
 */
export function judgeConvert({ color, start, after, done }) {
  if (!after) return { state: 'going' };
  if (mates(after, other(color))) return { state: 'failed', text: t('practice.judge.allowsMate') };
  const have = winFor(after, color), had = winFor(start, color);
  if (have < had - CONVERT_DROP) {
    return {
      state: 'failed',
      text: t('practice.judge.slipped', {
        now: advantageWords(after, color), nowScore: scoreText(after, color),
        start: advantageWords(start, color), startScore: scoreText(start, color),
      }),
    };
  }
  return { state: done >= CONVERT_MOVES ? 'passed' : 'going' };
}

// ------------------------------------------------------------------ Progress: spaced repetition
// Each exercise has a level (design.md §5.6, adapting Chessable's schedule): solving it moves it up
// one level, and it comes back after that level's days (1 day → 3 days → 1 week → 2 weeks →
// 1 month); reaching the last level marks it as mastered (it still comes back a month later, to
// check it is remembered). A failure sends it back to the start (level 0), due again today.
// Saved per exercise: { level, due ('YYYY-MM-DD', local day), tries, last (ms) }.

export const INTERVALS = [1, 3, 7, 14, 30]; // days to wait after reaching levels 1…5
export const MASTERED = INTERVALS.length;

const pad = n => String(n).padStart(2, '0');
/** The local day of a moment, as 'YYYY-MM-DD' (strings in this form sort like dates). */
export const dayKey = (ms = Date.now()) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** The day `n` days after `key`. */
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}
/** Whole days from `from` to `to` (both 'YYYY-MM-DD'). */
export function daysBetween(from, to) {
  const ms = k => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((ms(to) - ms(from)) / 864e5);
}

/**
 * One exercise's progress in the current form. Progress saved before 1.13 ({ tries, streak, last })
 * is carried over without loss: solved (streak ≥ 1) starts at level 1, due the day after its last
 * attempt; failed (streak 0) stays at level 0, due today.
 */
export function entryOf(p) {
  if (!p) return null;
  if (p.level != null && p.due) return p;
  const last = p.last || 0;
  const solved = p.streak > 0;
  return { level: solved ? 1 : 0, due: solved ? addDays(dayKey(last), 1) : dayKey(last), tries: p.tries || 1, last };
}

/** The whole progress in the current form (see entryOf). */
export const migrateProgress = progress => Object.fromEntries(Object.entries(progress || {}).map(([id, p]) => [id, entryOf(p)]));

/**
 * Status of an exercise: 'new' (never tried) | 'review' (failed last time) | 'solved' (levels 1–4)
 * | 'mastered' (level 5).
 */
export function statusOf(p) {
  const e = entryOf(p);
  if (!e) return 'new';
  if (!e.level) return 'review';
  return e.level >= MASTERED ? 'mastered' : 'solved';
}

/** Is it due on day `today` (it was tried and its day has come)? */
export const isDue = (p, today = dayKey()) => { const e = entryOf(p); return !!e && e.due <= today; };

/** Records an attempt. ok: solved without a wrong move, without the second hint and without the solution. */
export function recordAttempt(progress, id, ok, now = Date.now()) {
  const p = entryOf(progress[id]) || { level: 0, tries: 0 };
  const level = ok ? Math.min(p.level + 1, MASTERED) : 0;
  const due = ok ? addDays(dayKey(now), INTERVALS[level - 1]) : dayKey(now);
  return { ...progress, [id]: { level, due, tries: p.tries + 1, last: now } };
}

/** How many there are of each status, plus how many are due today: { total, new, review, solved, mastered, due }. */
export function countStatus(list, progress, today = dayKey()) {
  const c = { total: list.length, new: 0, review: 0, solved: 0, mastered: 0, due: 0 };
  for (const ex of list) {
    c[statusOf(progress[ex.id])]++;
    if (isDue(progress[ex.id], today)) c.due++;
  }
  return c;
}

export const inGroup = (ex, group) => group === 'all' || KINDS[ex.kind]?.group === group;

const dueOrder = progress => (a, b) => {
  const x = entryOf(progress[a.id]), y = entryOf(progress[b.id]);
  return x.due.localeCompare(y.due) || (x.last || 0) - (y.last || 0);
};

/**
 * Next exercise: first the ones due today (the longest-waiting first), then new ones (at random).
 * When there are none, null, unless `ahead` is set: then the one whose day comes soonest.
 */
export function pickNext(list, progress, { group = 'all', exclude = null, random = Math.random, today = dayKey(), ahead = false } = {}) {
  let pool = list.filter(ex => inGroup(ex, group));
  if (pool.length > 1) pool = pool.filter(ex => ex.id !== exclude);
  if (!pool.length) return null;
  const due = pool.filter(ex => isDue(progress[ex.id], today)).sort(dueOrder(progress));
  if (due.length) return due[0];
  const fresh = pool.filter(ex => !progress[ex.id]);
  if (fresh.length) return fresh[Math.floor(random() * fresh.length)];
  return ahead ? pool.sort(dueOrder(progress))[0] : null;
}

/** The next review among those not due today: { due ('YYYY-MM-DD'), count } or null. */
export function nextReview(list, progress, { group = 'all', today = dayKey() } = {}) {
  const days = list.filter(ex => inGroup(ex, group) && progress[ex.id] && !isDue(progress[ex.id], today)).map(ex => entryOf(progress[ex.id]).due);
  if (!days.length) return null;
  const due = days.sort()[0];
  return { due, count: days.filter(d => d === due).length };
}

export { other as opponent };
