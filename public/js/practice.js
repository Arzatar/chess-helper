// "Practica tus errores": ejercicios sacados de tus partidas analizadas. Sin interfaz, para poder
// probarlo. Un ejercicio es una posición en la que te tocaba mover, había algo concreto (un mate,
// material para ganar, una pieza que salvar, un mate que evitar) y se jugó otra cosa.
import { Chess } from 'chess.js';
import { winPct } from './eval.js';
import { explainMove } from './explain.js';
import { advantageWords, formatEvalFor } from './format.js';

const mates = (score, color) => score?.mate != null && score.win === color;
const mateIn = score => Math.abs(score.mate);
const other = c => (c === 'w' ? 'b' : 'w');
/** Probabilidad de ganar (0–100) desde el lado de `color`. */
const winFor = (score, color) => (color === 'w' ? winPct(score) : 100 - winPct(score));

export const MAX_MATE = 5; // mates más largos no se piden como ejercicio
export const MIN_WIN = 15; // probabilidad de ganar mínima (con la mejor jugada) para que valga la pena como ejercicio

/** Tipos de ejercicio: nombre, grupo del filtro y la primera pista. */
export const KINDS = {
  mate: { group: 'mate', hint: n => `Hay mate en ${n}. Empieza por las jugadas que dan jaque.` },
  material: { group: 'material', hint: () => 'Puedes ganar material: busca una pieza del rival sin defensa o una captura que salga bien.' },
  fork: { group: 'material', hint: () => 'Hay un ataque doble: una pieza tuya puede atacar dos cosas a la vez.' },
  save: { group: 'defend', hint: () => 'Una de tus piezas está amenazada: ponla a salvo.' },
  defend: { group: 'defend', hint: () => 'El rival te amenaza con mate: encuentra la defensa.' },
};
export const GROUPS = ['all', 'mate', 'material', 'defend'];

/** Tipo del ejercicio según lo que hacía la mejor jugada (null si no hay nada concreto que buscar). */
export function kindOf(better, beforeScore, color) {
  if (mates(beforeScore, color)) return mateIn(beforeScore) <= MAX_MATE ? 'mate' : null;
  if (!better) return null;
  if (/^ataca a la vez/.test(better)) return 'fork';
  if (/^(captura|gana)\b/.test(better)) return 'material';
  if (/^pone a salvo/.test(better)) return 'save';
  if (/^evita el mate/.test(better)) return 'defend';
  return null;
}

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function balance(chess, color) {
  let s = 0;
  for (const row of chess.board()) for (const p of row) if (p) s += (p.color === color ? 1 : -1) * VALUE[p.type];
  return s;
}

/**
 * Material que gana `color` siguiendo la línea `pv` en las primeras `plies` jugadas (contando
 * solo cuando el rival ya respondió, para no contar una captura que se devuelve).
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
 * Ejercicios de una partida analizada.
 * moves: jugadas como las da replay() ({ san, uci, color, fen }); results: análisis por posición;
 * info: clasificación de analyzeGame; colors: los bandos que llevabas tú.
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
    const kind = kindOf(why.better, before.score, m.color);
    if (!kind) return;
    // Si ya estabas perdido haga lo que hagas, no hay nada útil que practicar
    if (kind !== 'mate' && winFor(before.score, m.color) < MIN_WIN) return;
    // Ganar material tiene que verse en pocas jugadas; si no, es demasiado rebuscado como ejercicio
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

/** Quita los repetidos (la misma posición con la misma solución en varias partidas). */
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
 * ¿Sirve la jugada? Se juzga con la evaluación de Stockfish tras ella (`after`).
 * kind 'mate': tiene que seguir habiendo mate, en `n − 1` o menos. Otros: la ventaja no puede
 * quedar más de `tolerance` puntos de probabilidad por debajo de la que dejaba la mejor (`target`).
 * Devuelve { ok, remaining (mates), text (por qué no sirve) }.
 */
export function judge({ kind, color, n = null, target, after, tolerance = 6 }) {
  if (!after) return { ok: false, text: 'No se pudo comprobar la jugada.' };
  if (kind === 'mate') {
    if (mates(after, color)) {
      const remaining = mateIn(after);
      if (remaining <= n - 1) return { ok: true, remaining };
      return { ok: false, text: `Sigue habiendo mate, pero tarda más (en ${remaining + 1} en vez de ${n}). Hay uno más rápido.` };
    }
    return { ok: false, text: winFor(after, color) >= 70 ? 'Con esa jugada sigues ganando, pero ya no hay mate.' : `Con esa jugada ya no hay mate (${advantageWords(after, color)}).` };
  }
  if (mates(after, color)) return { ok: true };
  if (mates(after, other(color)) && !mates(target, other(color))) return { ok: false, text: 'Con esa jugada el rival te puede dar mate.' };
  const have = winFor(after, color), want = winFor(target, color);
  if (have >= want - tolerance) return { ok: true };
  return { ok: false, text: `Con esa jugada: ${advantageWords(after, color)} (${scoreText(after, color)}). Con la mejor: ${advantageWords(target, color)} (${scoreText(target, color)}).` };
}

/** Evaluación desde tu lado, para mostrar: "+2,4", "−0,8", "mate a tu favor", "mate en contra". */
export function scoreText(score, color) {
  if (!score) return '?';
  if (score.mate != null) return score.win === color ? 'mate a tu favor' : 'mate en contra';
  return formatEvalFor(score, color);
}

// ------------------------------------------------------------------ Progreso y repaso

/** Estado de un ejercicio: 'new' | 'review' (fallado la última vez) | 'solved' | 'mastered' (2 seguidas a la primera). */
export function statusOf(p) {
  if (!p) return 'new';
  if (!p.streak) return 'review';
  return p.streak >= 2 ? 'mastered' : 'solved';
}

/** Registra un intento. firstTry: lo resolvió sin fallar ni ver la solución. */
export function recordAttempt(progress, id, firstTry, now = Date.now()) {
  const p = progress[id] || { tries: 0, streak: 0 };
  return { ...progress, [id]: { tries: p.tries + 1, streak: firstTry ? p.streak + 1 : 0, last: now } };
}

/** Cuántos hay de cada estado: { total, new, review, solved, mastered }. */
export function countStatus(list, progress) {
  const c = { total: list.length, new: 0, review: 0, solved: 0, mastered: 0 };
  for (const ex of list) c[statusOf(progress[ex.id])]++;
  return c;
}

export const inGroup = (ex, group) => group === 'all' || KINDS[ex.kind]?.group === group;

/**
 * Siguiente ejercicio: primero los fallados (el más antiguo primero), luego los nuevos (al azar),
 * luego los resueltos y al final los dominados (los que hace más tiempo que no salen).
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
