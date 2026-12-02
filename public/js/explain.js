// Explains in words why a move is bad and what the best move achieved, from the lines Stockfish
// already computed during the analysis: it replays them with chess.js and looks for concrete
// causes (undefended piece, ignored threat, fork, mate, material won or lost).
// Scores are from White's point of view: { cp } or { mate, win }.
//
// Sentences are built only from those verified facts, in the interface language: every word comes
// from the catalog (public/locales/<lang>/explain.json) through t(). Grammar that differs between
// languages lives in the catalog as ready-made noun phrases (Spanish gender and articles,
// "el caballo" / "la dama", English "a knight" / "the queen"), plus a final pass per language
// (Spanish contractions "del" / "al"). Moves inside sentences are standard English SAN; the UI
// converts them with displaySanInText.
import { Chess } from 'chess.js';
import { formatEvalFor } from './format.js';
import { t, has, language } from './i18n.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const other = c => (c === 'w' ? 'b' : 'w');
const toMove = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const mates = (score, color) => score?.mate != null && score.win === color;
const mateIn = score => Math.abs(score.mate);
const isEmpty = obj => !Object.keys(obj).length;

// ---- Words (catalog) and small grammar helpers ----

const tx = (key, values) => t(`explain.${key}`, values);
/** "the knight" / "el caballo" */
const theP = type => tx(`piece.the.${type}`);
/** "a knight", "the queen" / "un caballo", "una torre", "la dama" (counting one piece) */
const aP = type => tx(`piece.a.${type}`);
/** "the knight on g5" / "el caballo de g5" */
const pieceOn = (type, square) => tx('piece.on', { piece: theP(type), square });
/** Number word for counts ("two", "dos"); digits past the catalog's list. */
const numberWord = n => (has(`explain.number.${n}`) ? tx(`number.${n}`) : String(n));
/** "a, b and c" / "a, b y c" */
function listText(items) {
  if (items.length <= 1) return items.join('');
  return tx('list', { rest: items.slice(0, -1).join(', '), last: items.at(-1) });
}

// Spanish contractions: the sentences are built from pieces ("de" + "el caballo"), so the final
// text is fixed up here: "de el" -> "del", "a el" -> "al".
const contract = text => text.replace(/\b([Dd])e el\b/g, '$1el').replace(/\b([Aa]) el\b/g, '$1l');
const FINISH = { es: contract };
const finish = text => (typeof text === 'string' && FINISH[language()] ? FINISH[language()](text) : text);

// ---- Board facts ----

function tryMove(chess, uci) {
  try { return chess.move(toMove(uci)); } catch { return null; }
}

function counts(chess) {
  const c = { w: {}, b: {} };
  for (const row of chess.board()) for (const sq of row) if (sq) c[sq.color][sq.type] = (c[sq.color][sq.type] || 0) + 1;
  return c;
}
const material = cnt => Object.entries(cnt).reduce((s, [type, n]) => s + (type === 'k' ? 0 : VALUE[type] * n), 0);
const missing = (from, to) => Object.fromEntries(Object.entries(from)
  .map(([type, n]) => [type, n - (to[type] || 0)]).filter(([, n]) => n > 0));

// Cancels what was traded (knight for knight): only the real difference is left
function net(gained, lost) {
  const g = { ...gained }, l = { ...lost };
  const cancel = (tg, tl) => { const m = Math.min(g[tg] || 0, l[tl] || 0); if (m) { g[tg] -= m; l[tl] -= m; } };
  for (const type of Object.keys(g)) cancel(type, type);
  // Knight and bishop are worth the same: trading one for the other wins or loses nothing
  cancel('n', 'b');
  cancel('b', 'n');
  const strip = o => Object.fromEntries(Object.entries(o).filter(([, n]) => n > 0));
  return [strip(g), strip(l)];
}

// "a knight and two pawns" (from highest to lowest value)
function describe(cnt) {
  return listText(Object.entries(cnt).sort((x, y) => VALUE[y[0]] - VALUE[x[0]])
    .map(([type, n]) => (n === 1 ? aP(type) : tx(`piece.many.${type}`, { count: numberWord(n) }))));
}
// "a knight for a pawn": what was won (or lost) net, and what it cost
const tradeText = (plus, minus) => (isEmpty(minus) ? describe(plus) : tx('trade', { plus: describe(plus), minus: describe(minus) }));

// Line in notation with move numbers: "5...Nxe5 6.dxe5 Qxd1"
function lineText(fen, moves) {
  let num = +fen.split(' ')[5] || 1;
  return moves.map((m, i) => {
    const prefix = m.color === 'w' ? `${num}.` : (i === 0 ? `${num}...` : '');
    if (m.color === 'b') num++;
    return prefix + m.san;
  }).join(' ');
}
function mateLine(fen, pv, n) {
  const chess = new Chess(fen);
  const moves = (pv || []).slice(0, n * 2 - 1).map(u => tryMove(chess, u)).filter(Boolean);
  return moves.length ? `: ${lineText(fen, moves)}` : '';
}

/**
 * Follows an engine line until the material changes end (at most 8 moves) and returns the balance
 * for `color`, what it won and lost net, and the moves up to there.
 */
function playOut(fen, ucis, color, { quiet = true } = {}) {
  const chess = new Chess(fen);
  const start = counts(chess);
  const moves = [];
  const captures = [];
  // The line is followed until, after the first capture, there are two moves in a row without
  // captures (at most 8 moves; 12 when looking for losses further ahead)
  for (const u of ucis.slice(0, quiet ? 8 : 12)) {
    const m = tryMove(chess, u);
    if (!m) break;
    moves.push(m);
    if (m.captured || m.promotion) captures.push(moves.length - 1);
    if (quiet && captures.length && moves.length - 1 - captures.at(-1) >= 2) break;
  }
  // If the line ends right on a capture, it does not count: we cannot see whether it is recaptured
  if (captures.at(-1) === moves.length - 1 && moves.length > 1) captures.pop();
  const lastCapture = captures.length ? captures.at(-1) : -1;
  const settled = new Chess(fen);
  for (const m of moves.slice(0, lastCapture + 1)) settled.move(m.san);
  const end = counts(settled);
  const opp = other(color);
  const [gained, lost] = net(missing(start[opp], end[opp]), missing(start[color], end[color]));
  return {
    delta: (material(end[color]) - material(end[opp])) - (material(start[color]) - material(start[opp])),
    gained,
    lost,
    moves: moves.slice(0, Math.min(moves.length, lastCapture + 2)),
  };
}

// Pieces of `color` that can be lost: attacked and undefended, or attacked by a cheaper piece
function threatened(chess, color) {
  const out = [];
  for (const row of chess.board()) for (const p of row) {
    if (!p || p.color !== color || p.type === 'k') continue;
    const attackers = chess.attackers(p.square, other(color));
    if (!attackers.length) continue;
    const cheapest = Math.min(...attackers.map(sq => VALUE[chess.get(sq).type]));
    if (!chess.attackers(p.square, color).length || cheapest < VALUE[p.type]) out.push({ square: p.square, type: p.type });
  }
  return out;
}

// Valuable enemy pieces attacked by the piece on `square` (to detect forks)
function forkTargets(chess, square) {
  const piece = chess.get(square);
  if (!piece) return [];
  const targets = [];
  for (const row of chess.board()) for (const p of row) {
    if (!p || p.color === piece.color || p.type === 'p') continue;
    if (!chess.attackers(p.square, piece.color).includes(square)) continue;
    if (p.type === 'k' || VALUE[p.type] > VALUE[piece.type] || !chess.attackers(p.square, p.color).length) targets.push(p);
  }
  return targets.length >= 2 ? targets : [];
}
// "the queen and the rook"
const targetsText = ts => listText([...ts].sort((x, y) => VALUE[y.type] - VALUE[x.type]).map(p => theP(p.type)));

// Evaluation from the side of whoever moved: "+0.6", "−1.2"
function fromSide(score, color) {
  if (!score) return '?';
  if (score.mate != null) return tx(score.win === color ? 'eval.mateFor' : 'eval.mateAgainst');
  return formatEvalFor(score, color);
}

/** Why the move played is bad (second person: "You leave…", "You lose…"). */
function whyBad({ fenBefore, uci, color, cls, before, after }) {
  const opp = other(color);
  const chess = new Chess(fenBefore);
  const threatsBefore = threatened(chess, color);
  const played = tryMove(chess, uci);
  if (!played) return null;
  const fenAfter = chess.fen();

  // Immediate draw: typical of a won endgame that slips away (stalemate or no material to mate)
  const end = new Chess(fenAfter);
  if (end.isStalemate() || end.isInsufficientMaterial()) {
    const cp = before.score?.cp != null ? (color === 'w' ? before.score.cp : -before.score.cp) : 0;
    const winning = mates(before.score, color) ? tx('bad.hadMate', { n: mateIn(before.score) })
      : cp >= 200 ? tx('bad.wasWinning', { eval: fromSide(before.score, color) }) : '';
    if (end.isStalemate()) return tx('bad.stalemate', { king: tx(`king.${opp}`), winning });
    return tx('bad.insufficient', { winning });
  }

  // Mates: the most important thing comes first
  if (mates(before.score, opp) && mates(after.score, opp)) {
    const n = mateIn(after.score);
    return tx('bad.mateFaster', { n, line: mateLine(fenAfter, after.pv, n) });
  }
  if (mates(after.score, opp)) {
    const n = mateIn(after.score);
    return tx('bad.allowsMate', { n, line: mateLine(fenAfter, after.pv, n) });
  }
  if (mates(before.score, color) && !mates(after.score, color)) {
    return tx('bad.missesMate', { n: mateIn(before.score) });
  }
  // Still mating, but slower (the mate after the move is counted from the opponent's turn: + this move)
  if (mates(before.score, color) && mates(after.score, color)) {
    return tx('bad.slowerMate', { before: mateIn(before.score), after: mateIn(after.score) + 1 });
  }

  // An opponent's promotion does not show up as a lost piece (the opponent gains a queen): it is said apart
  const promotion = res => {
    const promo = res.delta <= -2 && res.moves.find(x => x.promotion && x.color === opp);
    return promo ? tx('bad.promotion', { line: lineText(fenBefore, res.moves.slice(0, res.moves.indexOf(promo) + 1)) }) : null;
  };

  const ex = playOut(fenBefore, [uci, ...(after.pv || [])], color);
  if (promotion(ex)) return promotion(ex);
  if (ex.delta <= -1 && !isEmpty(ex.lost)) {
    // Cause: what the opponent's reply captures or threatens
    let cause = null, named = null;
    const replyBoard = new Chess(fenAfter);
    const reply = after.pv?.[0] && tryMove(replyBoard, after.pv[0]);
    if (reply?.captured && (reply.captured !== 'p' || material(ex.lost) <= 1)) {
      const sq = reply.to, type = reply.captured;
      named = type;
      if (sq === played.to && new Chess(fenAfter).attackers(sq, color).length) {
        cause = tx('cause.capturable', { piece: pieceOn(type, sq), it: tx(`piece.it.${type}`), attacker: aP(reply.piece) });
      } else if (sq !== played.to && threatsBefore.some(x => x.square === sq)) {
        cause = tx('cause.threat', { piece: pieceOn(type, sq) });
      } else {
        cause = tx('cause.undefended', { piece: pieceOn(type, sq) });
      }
    } else if (reply) {
      const fork = forkTargets(replyBoard, reply.to);
      if (fork.length) cause = tx('cause.fork', { piece: theP(reply.piece), square: reply.to, targets: targetsText(fork) });
    }
    const line = lineText(fenBefore, ex.moves);
    const onlyThat = named && isEmpty(ex.gained) && Object.keys(ex.lost).length === 1 && ex.lost[named] === 1;
    if (onlyThat) return tx('bad.causeOnly', { cause, line });
    const lost = tradeText(ex.lost, ex.gained);
    return cause ? tx('bad.causeAndLoss', { cause, material: lost, line }) : tx('bad.loss', { material: lost, line });
  }

  // What is lost a few moves later (for example, a pawn that promotes)
  const later = playOut(fenBefore, [uci, ...(after.pv || [])], color, { quiet: false });
  if (promotion(later)) return promotion(later);
  if (later.delta <= -2 && !isEmpty(later.lost)) {
    return tx('bad.lossLater', { material: tradeText(later.lost, later.gained), line: lineText(fenBefore, later.moves) });
  }

  const change = { from: fromSide(before.score, color), to: fromSide(after.score, color) };
  return tx(cls === 'miss' ? 'bad.missed' : 'bad.worse', change);
}

/**
 * What a move achieves: { kind, text } or null. text is in third person without a subject
 * ("captures…", "wins…", "mates…"); kind is a language-independent code for the same fact
 * ('mate', 'fork', 'material', 'save', 'defend', 'resist').
 * played: the move actually made (so the best move is not credited with something it also did).
 * compare: evaluation after the move made (for the fallback text).
 */
const did = (kind, text) => ({ kind, text });
function whatItDoes({ fenBefore, uci, pv, color, score, played = null, compare = null, concreteOnly = false }) {
  const opp = other(color);
  const chess = new Chess(fenBefore);
  const threatsBefore = threatened(chess, color);
  const m = tryMove(chess, uci);
  if (!m) return null;

  if (mates(score, color)) {
    const n = mateIn(score);
    return did('mate', tx('good.mate', { n, line: mateLine(fenBefore, pv?.length ? pv : [uci], n) }));
  }

  const ex = playOut(fenBefore, pv?.length ? pv : [uci], color);
  const fork = forkTargets(chess, m.to);
  const check = m.san.includes('+') ? tx('good.withCheck') : '';
  if (ex.delta >= 1 && !isEmpty(ex.gained)) {
    const line = lineText(fenBefore, ex.moves);
    const won = tradeText(ex.gained, ex.lost);
    if (m.captured) {
      const undefended = !new Chess(fenBefore).attackers(m.to, opp).length;
      const capture = tx(undefended ? 'good.captureUndefended' : 'good.capture', { piece: pieceOn(m.captured, m.to) });
      const onlyThat = isEmpty(ex.lost) && Object.keys(ex.gained).length === 1 && ex.gained[m.captured] === 1;
      return did('material', onlyThat
        ? tx('good.captureUp', { capture, gain: tx(`piece.up.${m.captured}`), line })
        : tx('good.captureWins', { capture, material: won, line }));
    }
    if (fork.length) return did('fork', tx('good.forkWins', { targets: targetsText(fork), check, material: won, line }));
    return did('material', tx('good.wins', { material: won, line }));
  }
  if (fork.length) return did('fork', tx('good.fork', { targets: targetsText(fork), check }));
  if (concreteOnly) return null;

  // Saves a threatened piece (only if the move made did not)
  const stillThreatened = threatened(chess, color).map(x => x.square);
  const saved = threatsBefore.find(x => VALUE[x.type] >= 3 &&
    (x.square === m.from ? !stillThreatened.includes(m.to) : !stillThreatened.includes(x.square)));
  if (saved && played) {
    const alt = new Chess(fenBefore);
    const pm = tryMove(alt, played);
    const playedSaved = pm && !threatened(alt, color).some(x => x.square === (saved.square === pm.from ? pm.to : saved.square));
    if (!playedSaved) return did('save', tx('good.saves', { piece: pieceOn(saved.type, saved.square), threatened: tx(`piece.threatened.${saved.type}`) }));
  }

  // Both mates are counted in the opponent's moves. If there is nothing concrete to say, the
  // evaluation and the line the comment already shows are enough.
  if (mates(compare, opp) && mates(score, opp)) return did('resist', tx('good.resists', { n: mateIn(score), m: mateIn(compare) }));
  if (mates(compare, opp)) return did('defend', tx('good.avoidsMate', { eval: fromSide(score, color) }));
  return null;
}

/**
 * Explanation of an analyzed move, in the interface language.
 * { fenBefore, uci, color, cls, before, after }: before/after = analysis results
 * ({ score, best, pv }) of the position before and after the move.
 * Returns { bad, better, betterKind } for mistakes and { good, goodKind } for great moves: bad is a full
 * sentence; better and good start in lowercase and without a subject, to write
 * "The best was Nf6: captures…" or "Bxg5 captures…". betterKind says what the best move achieves
 * whatever the language: 'mate', 'fork', 'material', 'save', 'defend', 'resist', or null when
 * there is nothing concrete.
 */
export function explainMove({ fenBefore, uci, color, cls, before, after }) {
  if (!before || !after) return {};
  try {
    if (['inaccuracy', 'mistake', 'miss', 'blunder'].includes(cls)) {
      const best = before.best && before.best !== uci
        ? whatItDoes({ fenBefore, uci: before.best, pv: before.pv, color, score: before.score, played: uci, compare: after.score })
        : null;
      return {
        bad: finish(whyBad({ fenBefore, uci, color, cls, before, after })),
        better: finish(best?.text ?? null),
        betterKind: best?.kind ?? null,
      };
    }
    if (['brilliant', 'great'].includes(cls)) {
      const isBest = uci === before.best;
      const pv = isBest ? before.pv : [uci, ...(after.pv || [])];
      // After the move, mate is counted from the opponent's turn: add the move just made
      const score = isBest ? before.score
        : after.score?.mate != null ? { ...after.score, mate: mateIn(after.score) + 1 } : after.score;
      const does = whatItDoes({ fenBefore, uci, pv, color, score, concreteOnly: true });
      return { good: finish(does?.text ?? null), goodKind: does?.kind ?? null };
    }
  } catch {
    // a failing explanation must never break the analysis
  }
  return {};
}

/**
 * What a move achieves, whatever the language ('mate', 'fork', 'material', or null when there is
 * nothing concrete): for the first step of a hint, before the move is played.
 */
export function bestMoveKind({ fenBefore, uci, pv, color, score }) {
  try {
    return whatItDoes({ fenBefore, uci, pv, color, score, concreteOnly: true })?.kind ?? null;
  } catch {
    return null;
  }
}
