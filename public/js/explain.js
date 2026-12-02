// Explica en palabras por qué una jugada es mala y qué conseguía la mejor, a partir de las líneas
// que ya calculó Stockfish en la revisión: las reproduce con chess.js y busca causas concretas
// (pieza sin defensa, amenaza no atendida, doble ataque, mate, material ganado o perdido).
// Las puntuaciones vienen desde el punto de vista de las blancas: { cp } o { mate, win }.
import { Chess } from 'chess.js';
import { formatEvalFor } from './format.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey' };
const PLURAL = { p: 'peones', n: 'caballos', b: 'alfiles', r: 'torres', q: 'damas' };
const NUMBER = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho'];
const feminine = t => t === 'r' || t === 'q';
const the = t => (feminine(t) ? 'la' : 'el');
const a = t => (t === 'q' ? 'la' : feminine(t) ? 'una' : 'un'); // "gana la dama", "una torre"
const pieceOn = (t, sq) => `${the(t)} ${NAME[t]} de ${sq}`;
const other = c => (c === 'w' ? 'b' : 'w');
const toMove = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const mates = (score, color) => score?.mate != null && score.win === color;
const mateIn = score => Math.abs(score.mate);
const isEmpty = obj => !Object.keys(obj).length;

function tryMove(chess, uci) {
  try { return chess.move(toMove(uci)); } catch { return null; }
}

function counts(chess) {
  const c = { w: {}, b: {} };
  for (const row of chess.board()) for (const sq of row) if (sq) c[sq.color][sq.type] = (c[sq.color][sq.type] || 0) + 1;
  return c;
}
const material = cnt => Object.entries(cnt).reduce((s, [t, n]) => s + (t === 'k' ? 0 : VALUE[t] * n), 0);
const missing = (from, to) => Object.fromEntries(Object.entries(from)
  .map(([t, n]) => [t, n - (to[t] || 0)]).filter(([, n]) => n > 0));

// Cancela lo que se intercambió (caballo por caballo): queda solo la diferencia real
function net(gained, lost) {
  const g = { ...gained }, l = { ...lost };
  const cancel = (tg, tl) => { const m = Math.min(g[tg] || 0, l[tl] || 0); if (m) { g[tg] -= m; l[tl] -= m; } };
  for (const t of Object.keys(g)) cancel(t, t);
  // Caballo y alfil valen lo mismo: cambiar uno por otro no gana ni pierde nada
  cancel('n', 'b');
  cancel('b', 'n');
  const strip = o => Object.fromEntries(Object.entries(o).filter(([, n]) => n > 0));
  return [strip(g), strip(l)];
}

// "un caballo y dos peones" (de mayor a menor valor)
function describe(cnt) {
  const parts = Object.entries(cnt).sort((x, y) => VALUE[y[0]] - VALUE[x[0]])
    .map(([t, n]) => (n === 1 ? `${a(t)} ${NAME[t]}` : `${NUMBER[n] || n} ${PLURAL[t]}`));
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}`;
}
const tradeText = (verb, plus, minus) => `${verb} ${describe(plus)}${isEmpty(minus) ? '' : ` a cambio de ${describe(minus)}`}`;

// Línea en notación con números de jugada: "5...Nxe5 6.dxe5 Qxd1"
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
 * Sigue una línea del motor hasta que terminan los cambios de material (como mucho 8 jugadas)
 * y devuelve el balance para `color`, lo que ganó y perdió en limpio, y las jugadas hasta ahí.
 */
function playOut(fen, ucis, color, { quiet = true } = {}) {
  const chess = new Chess(fen);
  const start = counts(chess);
  const moves = [];
  const captures = [];
  // Se sigue la línea hasta que, tras la primera captura, haya dos jugadas seguidas sin capturas
  // (como mucho 8 jugadas; 12 al buscar pérdidas más lejanas)
  for (const u of ucis.slice(0, quiet ? 8 : 12)) {
    const m = tryMove(chess, u);
    if (!m) break;
    moves.push(m);
    if (m.captured || m.promotion) captures.push(moves.length - 1);
    if (quiet && captures.length && moves.length - 1 - captures.at(-1) >= 2) break;
  }
  // Si la línea termina justo en una captura, no cuenta: no se ve si el rival la recaptura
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

// Piezas de `color` que se pueden perder: atacadas y sin defensa, o atacadas por una pieza de menor valor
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

// Piezas rivales valiosas que ataca la pieza de `square` (para detectar dobles ataques)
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
function targetsText(ts) {
  const names = [...ts].sort((x, y) => VALUE[y.type] - VALUE[x.type]).map(t => `${the(t.type)} ${NAME[t.type]}`);
  return `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`;
}

// Evaluación desde el lado de quien movió: "+0,6", "−1,2"
function fromSide(score, color) {
  if (!score) return '?';
  if (score.mate != null) return score.win === color ? 'mate a tu favor' : 'mate en contra';
  return formatEvalFor(score, color);
}

// Spanish contractions: the sentences are built from pieces ("de" + "el caballo"), so the final
// text is fixed up here: "de el" → "del", "a el" → "al".
const contract = text => (typeof text === 'string' ? text.replace(/\b([Dd])e el\b/g, '$1el').replace(/\b([Aa]) el\b/g, '$1l') : text);
const contractAll = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, contract(v)]));

/** Por qué la jugada hecha es mala (segunda persona: "Dejas…", "Pierdes…"). */
function whyBad({ fenBefore, uci, color, cls, before, after }) {
  const opp = other(color);
  const chess = new Chess(fenBefore);
  const threatsBefore = threatened(chess, color);
  const played = tryMove(chess, uci);
  if (!played) return null;
  const fenAfter = chess.fen();

  // Tablas inmediatas: lo típico de un final ganado que se escapa (ahogado o sin material para mate)
  const end = new Chess(fenAfter);
  if (end.isStalemate() || end.isInsufficientMaterial()) {
    const cp = before.score?.cp != null ? (color === 'w' ? before.score.cp : -before.score.cp) : 0;
    const winning = mates(before.score, color) ? `, y tenías mate en ${mateIn(before.score)}`
      : cp >= 200 ? `, y ibas ganando (${fromSide(before.score, color)})` : '';
    if (end.isStalemate()) {
      return `Ahogas al rey ${opp === 'w' ? 'blanco' : 'negro'}: no está en jaque pero no tiene ninguna jugada legal, así que la partida termina en tablas${winning}. ` +
        'Antes de mover, revisa que el rey rival siga teniendo alguna casilla libre.';
    }
    return `Después de esta jugada ningún bando tiene piezas para dar mate: la partida termina en tablas${winning}.`;
  }

  // Mates: lo más importante va primero
  if (mates(before.score, opp) && mates(after.score, opp)) {
    return `Ya recibías mate, pero esta jugada lo acelera: mate en ${mateIn(after.score)}${mateLine(fenAfter, after.pv, mateIn(after.score))}.`;
  }
  if (mates(after.score, opp)) {
    return `Permite mate en ${mateIn(after.score)}${mateLine(fenAfter, after.pv, mateIn(after.score))}.`;
  }
  if (mates(before.score, color) && !mates(after.score, color)) {
    return `Dejas escapar un mate en ${mateIn(before.score)}.`;
  }

  // Una coronación del rival no aparece como pieza perdida (el rival gana una dama): se dice aparte
  const promotion = res => {
    const promo = res.delta <= -2 && res.moves.find(x => x.promotion && x.color === opp);
    return promo ? `Permites que el rival corone un peón: ${lineText(fenBefore, res.moves.slice(0, res.moves.indexOf(promo) + 1))}.` : null;
  };

  const ex = playOut(fenBefore, [uci, ...(after.pv || [])], color);
  if (promotion(ex)) return promotion(ex);
  if (ex.delta <= -1 && !isEmpty(ex.lost)) {
    // Causa: qué captura o amenaza la respuesta del rival
    let cause = null, named = null;
    const replyBoard = new Chess(fenAfter);
    const reply = after.pv?.[0] && tryMove(replyBoard, after.pv[0]);
    if (reply?.captured && (reply.captured !== 'p' || material(ex.lost) <= 1)) {
      const sq = reply.to, t = reply.captured;
      named = t;
      if (sq === played.to && new Chess(fenAfter).attackers(sq, color).length) {
        cause = `Pones ${pieceOn(t, sq)} donde ${feminine(t) ? 'la' : 'lo'} puede capturar ${a(reply.piece)} ${NAME[reply.piece]}`;
      } else if (sq !== played.to && threatsBefore.some(x => x.square === sq)) {
        cause = `No atiendes la amenaza sobre ${pieceOn(t, sq)}`;
      } else {
        cause = `Dejas ${pieceOn(t, sq)} sin defensa`;
      }
    } else if (reply) {
      const fork = forkTargets(replyBoard, reply.to);
      if (fork.length) cause = `Permites un ataque doble de ${the(reply.piece)} ${NAME[reply.piece]} en ${reply.to} contra ${targetsText(fork)}`;
    }
    const line = lineText(fenBefore, ex.moves);
    const onlyThat = named && isEmpty(ex.gained) && Object.keys(ex.lost).length === 1 && ex.lost[named] === 1;
    if (onlyThat) return `${cause}: ${line}.`;
    const loss = tradeText('pierdes', ex.lost, ex.gained);
    return cause ? `${cause} y ${loss}: ${line}.` : `${loss.charAt(0).toUpperCase()}${loss.slice(1)}: ${line}.`;
  }

  // Lo que se pierde unas jugadas más adelante (por ejemplo, un peón que corona)
  const later = playOut(fenBefore, [uci, ...(after.pv || [])], color, { quiet: false });
  if (promotion(later)) return promotion(later);
  if (later.delta <= -2 && !isEmpty(later.lost)) {
    return `Unas jugadas después ${tradeText('pierdes', later.lost, later.gained)}: ${lineText(fenBefore, later.moves)}.`;
  }

  const change = `de ${fromSide(before.score, color)} a ${fromSide(after.score, color)}`;
  if (cls === 'miss') return `No aprovechas el error del rival: tu posición pasa ${change}.`;
  return `No pierdes material de inmediato, pero tu posición empeora: ${change}.`;
}

/**
 * Qué consigue una jugada (tercera persona, sin sujeto: "captura…", "gana…", "da mate…").
 * played: la jugada que realmente se hizo (para no atribuirle a la mejor algo que también hacía).
 * compare: evaluación tras la jugada hecha (para el texto de respaldo).
 */
function whatItDoes({ fenBefore, uci, pv, color, score, played = null, compare = null, concreteOnly = false }) {
  const opp = other(color);
  const chess = new Chess(fenBefore);
  const threatsBefore = threatened(chess, color);
  const m = tryMove(chess, uci);
  if (!m) return null;

  if (mates(score, color)) return `da mate en ${mateIn(score)}${mateLine(fenBefore, pv?.length ? pv : [uci], mateIn(score))}`;

  const ex = playOut(fenBefore, pv?.length ? pv : [uci], color);
  const fork = forkTargets(chess, m.to);
  if (ex.delta >= 1 && !isEmpty(ex.gained)) {
    const line = lineText(fenBefore, ex.moves);
    if (m.captured) {
      const undefended = !new Chess(fenBefore).attackers(m.to, opp).length;
      const capture = `captura ${pieceOn(m.captured, m.to)}${undefended ? ', que estaba sin defensa,' : ''}`;
      const onlyThat = isEmpty(ex.lost) && Object.keys(ex.gained).length === 1 && ex.gained[m.captured] === 1;
      return onlyThat
        ? `${capture} y queda con ${a(m.captured)} ${NAME[m.captured]} de ventaja: ${line}`
        : `${capture} y gana ${tradeText('', ex.gained, ex.lost).trim()}: ${line}`;
    }
    if (fork.length) return `ataca a la vez ${targetsText(fork)}${m.san.includes('+') ? ' (con jaque)' : ''} y ${tradeText('gana', ex.gained, ex.lost)}: ${line}`;
    return `${tradeText('gana', ex.gained, ex.lost)}: ${line}`;
  }
  if (fork.length) return `ataca a la vez ${targetsText(fork)}${m.san.includes('+') ? ' (con jaque)' : ''}`;
  if (concreteOnly) return null;

  // Pone a salvo una pieza amenazada (solo si la jugada hecha no lo hizo)
  const stillThreatened = threatened(chess, color).map(x => x.square);
  const saved = threatsBefore.find(x => VALUE[x.type] >= 3 &&
    (x.square === m.from ? !stillThreatened.includes(m.to) : !stillThreatened.includes(x.square)));
  if (saved && played) {
    const alt = new Chess(fenBefore);
    const pm = tryMove(alt, played);
    const playedSaved = pm && !threatened(alt, color).some(x => x.square === (saved.square === pm.from ? pm.to : saved.square));
    if (!playedSaved) return `pone a salvo ${pieceOn(saved.type, saved.square)}, que estaba ${feminine(saved.type) ? 'amenazada' : 'amenazado'}`;
  }

  // Ambos mates se cuentan en jugadas del rival. Si no hay nada concreto que decir, la evaluación
  // y la línea que ya muestra el comentario bastan.
  if (mates(compare, opp) && mates(score, opp)) return `resiste más: el mate llega en ${mateIn(score)} en vez de ${mateIn(compare)}`;
  if (mates(compare, opp)) return `evita el mate (tu posición queda en ${fromSide(score, color)})`;
  return null;
}

/**
 * Explicación de una jugada revisada.
 * { fenBefore, uci, color, cls, before, after }: before/after = resultados de la revisión
 * ({ score, best, pv }) de la posición antes y después de la jugada.
 * Devuelve { bad, better, good }: bad es una frase completa; better y good empiezan en minúscula
 * y sin sujeto, para escribir "La mejor era Nf6: captura…" o "Bxg5 captura…".
 */
export function explainMove({ fenBefore, uci, color, cls, before, after }) {
  if (!before || !after) return {};
  try {
    if (['inaccuracy', 'mistake', 'miss', 'blunder'].includes(cls)) {
      return contractAll({
        bad: whyBad({ fenBefore, uci, color, cls, before, after }),
        better: before.best && before.best !== uci
          ? whatItDoes({ fenBefore, uci: before.best, pv: before.pv, color, score: before.score, played: uci, compare: after.score })
          : null,
      });
    }
    if (['brilliant', 'great'].includes(cls)) {
      const isBest = uci === before.best;
      const pv = isBest ? before.pv : [uci, ...(after.pv || [])];
      // Tras la jugada, el mate se cuenta desde el turno del rival: hay que sumar la jugada hecha
      const score = isBest ? before.score
        : after.score?.mate != null ? { ...after.score, mate: mateIn(after.score) + 1 } : after.score;
      return contractAll({ good: whatItDoes({ fenBefore, uci, pv, color, score, concreteOnly: true }) });
    }
  } catch {
    // una explicación que falla nunca debe romper la revisión
  }
  return {};
}
