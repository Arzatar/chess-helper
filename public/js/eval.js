// Evaluation utilities: win probability, move classification and accuracy.
// Scores are always from White's point of view: { cp } or { mate, win }.
// The rules imitate chess.com's game review (whose algorithm is not public); they were calibrated
// with games reviewed on chess.com.
import { formatEval } from './format.js';
import { t } from './i18n.js';
import { Chess } from 'chess.js';

const WIN_K = 0.00368208;  // centipawns → win probability curve (Lichess's)

// Tunable parameters. The categories were calibrated with 5 chess.com reviews (counts per
// category); accuracy, with 300 official chess.com accuracies (150 games, Elo ~300 to ~3000),
// validated on 30 % of the games that were not used for fitting (mean error ~3.5 points).
// Losses are in win-probability points (0–100) of the side that moved.
export const TUNING = {
  bestTol: 0,        // a loss below this counts as "Best" even if it is not the engine's exact move (0 = off)
  secondCp: 20,      // if the move is the engine's 2nd choice and is worth at most this much less (centipawns), it is "Best" (-1 = no)
  secondMate: 1,     // same with mates: the 2nd choice mates in at most this many more moves
  excellent: 2,      // loss < excellent → Excellent
  good: 5,           // < good → Good
  inaccuracy: 10,    // < inaccuracy → Inaccuracy
  mistake: 20,       // < mistake → Mistake; from there on, Blunder
  greatGap: 7,       // minimum lead of the best move over the second for "Great"
  // Accuracy: chess.com also punishes weak moves with a big advantage, so it uses a much flatter
  // curve than the categories, with almost no evaluation cap.
  accDecay: 0.15,    // how fast a move's accuracy drops with its loss (Lichess: 0.0435)
  accCapCp: 8000,    // evaluation cap for accuracy (in centipawns; mates count as the cap)
  accWinK: 0.0025,   // probability curve used only for accuracy (Lichess's is 0.00368)
  accAgg: 'mean',    // 'mean' (simple average) or 'lichess' (weighted + harmonic)
  // Compresses large evaluations (cp' = S·ln(1+|cp|/S)) before the curve: losing a pawn at +9
  // barely counts, but dropping from +5 to +1.5 does (0 = no compression)
  accCompress: 800,
  accDecayElo: 0.2,  // per-level adjustment (chess.com is stricter with low Elo): the decay is multiplied by e^(accDecayElo·(1500−Elo)/1000) when the Elo is known
};

// White's win probability (0–100).
export function winPct(score) {
  if (!score) return 50;
  if (score.mate != null) return score.win === 'w' ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-WIN_K * score.cp)) - 1);
}

/** Evaluation as text from White's side ("+0.22", "−1.5", "M3"); see format.js. */
export function formatScore(score, decimals = 2) {
  return formatEval(score, decimals);
}

// Move categories. `label` ("Blunder") and `verb` ("is a blunder", written after the move:
// "7… Qxe6 is a blunder") are read from the catalogs in the current interface language each time
// they are used. The icons of each category are in icons.js and their colors in app.css
// (--cls-<category>), the single source for the icons, the chart and the summary.
const category = cls => ({
  get label() { return t(`chess.class.${cls}.label`); },
  get verb() { return t(`chess.class.${cls}.verb`); },
  get meaning() { return t(`chess.class.${cls}.meaning`); }, // the legend's text (design.md §3.5)
});
export const CLASSES = {
  brilliant:  category('brilliant'),
  great:      category('great'),
  best:       category('best'),
  excellent:  category('excellent'),
  good:       category('good'),
  book:       category('book'),
  inaccuracy: category('inaccuracy'),
  mistake:    category('mistake'),
  miss:       category('miss'),
  blunder:    category('blunder'),
};
export const CLASS_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const SEVERITY = ['inaccuracy', 'mistake', 'blunder'];
const atLeast = (cls, min) => (SEVERITY.indexOf(cls) >= SEVERITY.indexOf(min) ? cls : min);

// ------------------------------------------------------------------ Opening book
const START_KEY = posKey(new Chess().fen());
export function posKey(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

// ------------------------------------------------------------------ Material (for sacrifices)
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function material(chess, color) {
  let sum = 0;
  for (const row of chess.board()) for (const sq of row) if (sq) sum += (sq.color === color ? 1 : -1) * VALUE[sq.type];
  return sum;
}

// Does the move give up material that the opponent can win and that is not won back right away?
// Follows the opponent's best line from the resulting position.
function isSacrifice(fenBefore, fenAfter, pv, color) {
  const m0 = material(new Chess(fenBefore), color);
  const c = new Chess(fenAfter);
  const seen = [];
  for (const u of pv.slice(0, 4)) {
    try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    seen.push(material(c, color) - m0);
  }
  // after the opponent's reply and ours (and two moves later) we still have less material
  return seen.length >= 2 && seen[1] <= -2 && (seen.length < 4 || seen[3] <= -2);
}

// ------------------------------------------------------------------ Game analysis
const moverWin = (score, color) => (color === 'w' ? winPct(score) : 100 - winPct(score));
const mates = (score, color) => score?.mate != null && score.win === color; // `color` delivers mate
const mateDist = score => Math.abs(score.mate);

// Is the engine's second choice worth practically the same as the first?
function nearlyBest(best, second, color, T) {
  if (T.secondCp < 0 || !best || !second) return false;
  if (mates(best, color) && mates(second, color)) return mateDist(second) - mateDist(best) <= T.secondMate;
  if (best.mate != null || second.mate != null) return false;
  const sign = color === 'w' ? 1 : -1;
  return (best.cp - second.cp) * sign <= T.secondCp;
}

function moveAccuracy(loss, decay) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-decay * loss) - 3.1669));
}

/**
 * Classifies every move that already has an evaluation before and after it.
 * game: { startFen, moves: [{ san, uci, to, fen, color }], ratings?: { w, b } }
 * results[i]: evaluation of position i (0 = start): { score, best, pv, second }
 * book: { names, book } from /data/openings.json (optional)
 * Returns { info: [...per move], accuracy: { w, b }, opening }.
 */
export function analyzeGame(game, results, book, tuning = {}) {
  const T = { ...TUNING, ...tuning };
  const { moves } = game;
  const info = [];
  let inBook = !!book && posKey(game.startFen) === START_KEY;
  let opening = null;

  moves.forEach((m, i) => {
    const before = results[i], after = results[i + 1];
    const fenBefore = i === 0 ? game.startFen : moves[i - 1].fen;
    const key = posKey(m.fen);
    if (!before || !after) {
      // Not evaluated yet: the book can still move forward
      if (inBook && !(key in book.book)) inBook = false;
      return;
    }
    const c = m.color, opp = c === 'w' ? 'b' : 'w';
    const wb = moverWin(before.score, c), wa = moverWin(after.score, c);
    const loss = Math.max(0, wb - wa);
    const isBest = m.uci === before.best || (m.uci === before.secondMove && nearlyBest(before.score, before.second, c, T));

    let cls = isBest || loss < T.bestTol ? 'best' : loss < T.excellent ? 'excellent' : loss < T.good ? 'good'
      : loss < T.inaccuracy ? 'inaccuracy' : loss < T.mistake ? 'mistake' : 'blunder';

    // Book: a position from a known opening, as long as the game has not left theory and the
    // move is not bad (some named "openings" are dubious, like 1.e4 Na6).
    if (inBook && key in book.book && loss < T.good) {
      cls = 'book';
      if (book.book[key] >= 0) opening = book.names[book.book[key]];
    } else {
      inBook = false;
    }

    if (cls !== 'book' && !isBest) {
      // Allowing a forced mate when the game was still alive
      if (!mates(before.score, opp) && mates(after.score, opp) && wb >= 2) cls = atLeast(cls, 'mistake');
      // Already getting mated, but speeds up the opponent's mate until it is imminent (3 moves or fewer)
      if (mates(before.score, opp) && mates(after.score, opp) && mateDist(after.score) <= 3) {
        const shrink = mateDist(before.score) - mateDist(after.score);
        if (shrink >= 4) cls = atLeast(cls, 'mistake');
        else if (shrink >= 2) cls = atLeast(cls, 'inaccuracy');
      }
    }

    // Miss: the better side does not take an opponent's gift, or lets a short mate slip away
    // (or makes it much longer: with the best move, mate in N becomes mate in N-1)
    const prev = info[i - 1];
    const missedShortMate = !isBest && mates(before.score, c) && mateDist(before.score) <= 4 &&
      (!mates(after.score, c) || mateDist(after.score) >= mateDist(before.score) + 3);
    const wastedGift = wb >= 50 && ['mistake', 'blunder'].includes(cls) && ['mistake', 'blunder', 'miss'].includes(prev?.cls);
    if (missedShortMate || wastedGift) {
      cls = 'miss';
    }

    // Great: the only good move (the second best was much worse), not counting obvious recaptures
    if (isBest && before.second) {
      const gap = wb - moverWin(before.second, c);
      const prevMove = moves[i - 1];
      const recapture = prevMove && prevMove.san.includes('x') && m.san.includes('x') && prevMove.to === m.to;
      if (gap >= T.greatGap && !recapture && wa < 97) cls = 'great';
    }

    // Brilliant: a sound sacrifice, without already being far ahead or ending up lost
    if ((isBest || loss < 2) && cls !== 'book' && wb < 90 && wa >= 45 && isSacrifice(fenBefore, m.fen, after.pv || [], c)) {
      cls = 'brilliant';
    }

    info[i] = { cls, loss, best: before.best, bestPv: before.pv };
  });

  return { info, accuracy: gameAccuracy(moves, results, T, game.ratings), opening };
}

// Game accuracy: average of each move's accuracy (or, Lichess style, a volatility-weighted mean
// plus a harmonic mean, depending on TUNING.accAgg).
export function gameAccuracy(moves, results, T, ratings = {}) {
  const decay = { w: T.accDecay, b: T.accDecay };
  for (const c of ['w', 'b']) if (ratings[c] > 0) decay[c] *= Math.exp(T.accDecayElo * (1500 - ratings[c]) / 1000);
  const wins = results.map(r => {
    if (!r?.score) return null;
    const s = r.score;
    let cp = s.mate != null ? (s.win === 'w' ? T.accCapCp : -T.accCapCp) : Math.max(-T.accCapCp, Math.min(T.accCapCp, s.cp));
    if (T.accCompress > 0) cp = Math.sign(cp) * T.accCompress * Math.log1p(Math.abs(cp) / T.accCompress);
    return 50 + 50 * (2 / (1 + Math.exp(-T.accWinK * cp)) - 1);
  });
  const n = wins.length;
  const ws = Math.max(2, Math.min(8, Math.floor(n / 10)));
  const std = xs => {
    const v = xs.filter(x => x != null);
    if (!v.length) return 0.5;
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / v.length);
  };
  const weights = [];
  for (let i = 0; i < ws - 2; i++) weights.push(std(wins.slice(0, ws)));
  for (let i = 0; i + ws <= n; i++) weights.push(std(wins.slice(i, i + ws)));

  const per = { w: [], b: [] };
  moves.forEach((m, i) => {
    if (wins[i] == null || wins[i + 1] == null) return;
    const b = m.color === 'w' ? wins[i] : 100 - wins[i];
    const a = m.color === 'w' ? wins[i + 1] : 100 - wins[i + 1];
    per[m.color].push({ acc: moveAccuracy(Math.max(0, b - a), decay[m.color]), w: Math.max(0.5, Math.min(12, weights[i] ?? 1)) });
  });
  const result = {};
  for (const c of ['w', 'b']) {
    const xs = per[c];
    if (!xs.length) { result[c] = null; continue; }
    const weighted = xs.reduce((s, x) => s + x.acc * x.w, 0) / xs.reduce((s, x) => s + x.w, 0);
    const harmonic = xs.length / xs.reduce((s, x) => s + 1 / Math.max(x.acc, 1), 0);
    const mean = xs.reduce((s, x) => s + x.acc, 0) / xs.length;
    result[c] = T.accAgg === 'mean' ? mean : (weighted + harmonic) / 2;
  }
  return result;
}
