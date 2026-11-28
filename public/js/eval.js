// Utilidades de evaluación: probabilidad de ganar, clasificación de jugadas y precisión.
// Las puntuaciones vienen siempre desde el punto de vista de las blancas: { cp } o { mate, win }.
// Las reglas imitan la revisión de chess.com (cuyo algoritmo no es público); se calibraron con
// partidas revisadas en chess.com.
import { Chess } from 'chess.js';

const WIN_K = 0.00368208;  // curva centipeones → probabilidad de ganar (la de Lichess)

// Parámetros ajustables. Las categorías se calibraron con 5 revisiones de chess.com (conteos por
// categoría); la precisión, con 300 precisiones oficiales de chess.com (150 partidas, Elo ~300 a ~3000),
// validada con un 30 % de partidas que no se usaron para ajustar (error promedio ~3,5 puntos). Las pérdidas están en puntos de probabilidad de ganar (0–100) del bando que movió.
export const TUNING = {
  bestTol: 0,        // con pérdida menor a esto cuenta como "Mejor" aunque no sea la jugada exacta del motor (0 = desactivado)
  secondCp: 20,      // si la jugada es la 2ª opción del motor y vale a lo sumo esto menos (centipeones), es "Mejor" (-1 = no)
  secondMate: 1,     // ídem con mates: la 2ª opción da mate en a lo sumo esta cantidad de jugadas más
  excellent: 2,      // pérdida < excellent → Excelente
  good: 5,           // < good → Bien
  inaccuracy: 10,    // < inaccuracy → Imprecisión
  mistake: 20,       // < mistake → Error; desde ahí, Error grave
  greatGap: 7,       // ventaja mínima de la mejor jugada sobre la segunda para "Genial"
  // Precisión: chess.com castiga también las jugadas flojas con ventaja grande, por eso usa una
  // curva mucho más plana que la de las categorías y casi sin tope de evaluación.
  accDecay: 0.15,    // qué tan rápido baja la precisión de una jugada según su pérdida (Lichess: 0.0435)
  accCapCp: 8000,    // tope de evaluación para la precisión (en centipeones; los mates cuentan como el tope)
  accWinK: 0.0025,   // curva de probabilidad usada solo para la precisión (la de Lichess es 0.00368)
  accAgg: 'mean',    // 'mean' (promedio simple) o 'lichess' (ponderada + armónica)
  // Comprime las evaluaciones grandes (cp' = S·ln(1+|cp|/S)) antes de la curva: perder un peón
  // estando +9 casi no cuenta, pero caer de +5 a +1,5 sí (0 = sin compresión)
  accCompress: 800,
  accDecayElo: 0.2,  // ajuste por nivel (chess.com exige más a los Elo bajos): la caída se multiplica por e^(accDecayElo·(1500−Elo)/1000) si se conoce el Elo
};

// Probabilidad de ganar de las blancas (0–100).
export function winPct(score) {
  if (!score) return 50;
  if (score.mate != null) return score.win === 'w' ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-WIN_K * score.cp)) - 1);
}

export function formatScore(score, decimals = 2) {
  if (!score) return '…';
  if (score.mate != null) {
    if (score.mate === 0) return score.win === 'w' ? '1-0' : '0-1';
    return (score.win === 'w' ? '#' : '#-') + Math.abs(score.mate);
  }
  const v = score.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(decimals);
}

export const CLASSES = {
  brilliant:  { label: 'Brillante',   symbol: '!!', color: '#26c2a3', verb: 'es brillante' },
  great:      { label: 'Genial',      symbol: '!',  color: '#5c8bb0', verb: 'es genial (la única buena)' },
  best:       { label: 'Mejor',       symbol: '★',  color: '#81b64c', verb: 'es la mejor jugada' },
  excellent:  { label: 'Excelente',   symbol: '👍', color: '#96bc4b', verb: 'es excelente' },
  good:       { label: 'Bien',        symbol: '✓',  color: '#96af8b', verb: 'está bien' },
  book:       { label: 'Libro',       symbol: '📖', color: '#a88865', verb: 'es teoría de apertura' },
  inaccuracy: { label: 'Imprecisión', symbol: '?!', color: '#f7c631', verb: 'es una imprecisión' },
  mistake:    { label: 'Error',       symbol: '?',  color: '#ffa459', verb: 'es un error' },
  miss:       { label: 'Omisión',     symbol: '✕',  color: '#ff7769', verb: 'es una omisión' },
  blunder:    { label: 'Error grave', symbol: '??', color: '#fa412d', verb: 'es un error grave' },
};
export const CLASS_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const SEVERITY = ['inaccuracy', 'mistake', 'blunder'];
const atLeast = (cls, min) => (SEVERITY.indexOf(cls) >= SEVERITY.indexOf(min) ? cls : min);

// ------------------------------------------------------------------ Libro de aperturas
const START_KEY = posKey(new Chess().fen());
export function posKey(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

// ------------------------------------------------------------------ Material (para sacrificios)
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function material(chess, color) {
  let sum = 0;
  for (const row of chess.board()) for (const sq of row) if (sq) sum += (sq.color === color ? 1 : -1) * VALUE[sq.type];
  return sum;
}

// ¿La jugada entrega material que el rival puede ganar y no se recupera enseguida?
// Sigue la mejor línea del rival desde la posición resultante.
function isSacrifice(fenBefore, fenAfter, pv, color) {
  const m0 = material(new Chess(fenBefore), color);
  const c = new Chess(fenAfter);
  const seen = [];
  for (const u of pv.slice(0, 4)) {
    try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    seen.push(material(c, color) - m0);
  }
  // tras la respuesta del rival y la nuestra (y dos jugadas después) seguimos con menos material
  return seen.length >= 2 && seen[1] <= -2 && (seen.length < 4 || seen[3] <= -2);
}

// ------------------------------------------------------------------ Análisis de la partida
const moverWin = (score, color) => (color === 'w' ? winPct(score) : 100 - winPct(score));
const mates = (score, color) => score?.mate != null && score.win === color; // `color` da mate
const mateDist = score => Math.abs(score.mate);

// ¿La segunda opción del motor vale prácticamente lo mismo que la primera?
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
 * Clasifica todas las jugadas que ya tienen evaluación antes y después.
 * game: { startFen, moves: [{ san, uci, to, fen, color }], ratings?: { w, b } }
 * results[i]: evaluación de la posición i (0 = inicial): { score, best, pv, second }
 * book: { names, book } de /data/openings.json (opcional)
 * Devuelve { info: [...por jugada], accuracy: { w, b }, opening }.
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
      // Sin evaluación aún: el libro igual puede avanzar
      if (inBook && !(key in book.book)) inBook = false;
      return;
    }
    const c = m.color, opp = c === 'w' ? 'b' : 'w';
    const wb = moverWin(before.score, c), wa = moverWin(after.score, c);
    const loss = Math.max(0, wb - wa);
    const isBest = m.uci === before.best || (m.uci === before.secondMove && nearlyBest(before.score, before.second, c, T));

    let cls = isBest || loss < T.bestTol ? 'best' : loss < T.excellent ? 'excellent' : loss < T.good ? 'good'
      : loss < T.inaccuracy ? 'inaccuracy' : loss < T.mistake ? 'mistake' : 'blunder';

    // Libro: posición de una apertura conocida, mientras la partida no haya salido de la teoría
    // y la jugada no sea mala (algunas "aperturas" con nombre son dudosas, como 1.e4 Na6).
    if (inBook && key in book.book && loss < T.good) {
      cls = 'book';
      if (book.book[key] >= 0) opening = book.names[book.book[key]];
    } else {
      inBook = false;
    }

    if (cls !== 'book' && !isBest) {
      // Dejarse dar un mate forzado cuando todavía había partida
      if (!mates(before.score, opp) && mates(after.score, opp) && wb >= 2) cls = atLeast(cls, 'mistake');
      // Ya recibía mate, pero acelera el mate del rival hasta dejarlo inminente (3 jugadas o menos)
      if (mates(before.score, opp) && mates(after.score, opp) && mateDist(after.score) <= 3) {
        const shrink = mateDist(before.score) - mateDist(after.score);
        if (shrink >= 4) cls = atLeast(cls, 'mistake');
        else if (shrink >= 2) cls = atLeast(cls, 'inaccuracy');
      }
    }

    // Omisión: quien va mejor no aprovecha un regalo del rival, o deja escapar un mate corto
    // (o lo alarga mucho: con la mejor jugada el mate en N pasa a ser en N-1)
    const prev = info[i - 1];
    const missedShortMate = !isBest && mates(before.score, c) && mateDist(before.score) <= 4 &&
      (!mates(after.score, c) || mateDist(after.score) >= mateDist(before.score) + 3);
    const wastedGift = wb >= 50 && ['mistake', 'blunder'].includes(cls) && ['mistake', 'blunder', 'miss'].includes(prev?.cls);
    if (missedShortMate || wastedGift) {
      cls = 'miss';
    }

    // Genial: la única jugada buena (la segunda mejor era mucho peor), sin contar recapturas obvias
    if (isBest && before.second) {
      const gap = wb - moverWin(before.second, c);
      const prevMove = moves[i - 1];
      const recapture = prevMove && prevMove.san.includes('x') && m.san.includes('x') && prevMove.to === m.to;
      if (gap >= T.greatGap && !recapture && wa < 97) cls = 'great';
    }

    // Brillante: un sacrificio correcto, sin estar ya ganando de sobra ni quedar perdido
    if ((isBest || loss < 2) && cls !== 'book' && wb < 90 && wa >= 45 && isSacrifice(fenBefore, m.fen, after.pv || [], c)) {
      cls = 'brilliant';
    }

    info[i] = { cls, loss, best: before.best, bestPv: before.pv };
  });

  return { info, accuracy: gameAccuracy(moves, results, T, game.ratings), opening };
}

// Precisión de la partida: promedio de la precisión de cada jugada (o al estilo Lichess, media
// ponderada por volatilidad + media armónica, según TUNING.accAgg).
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
