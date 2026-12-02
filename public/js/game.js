// Modelo de una Partida: posición inicial, jugadas, quién lleva cada lado (Tú o un bot), cambios
// de bot a mitad de partida, resultado y análisis guardado por posición. Sin interfaz, para poder
// probarlo. Todas las funciones devuelven una partida nueva (no modifican la recibida) y
// conservan su `id`: guardar varias veces la misma partida nunca crea otra.
import { Chess } from 'chess.js';

export const START_FEN = new Chess().fen();
export const VERSION = 2; // 2: result reasons are codes (1: Spanish text); version 1 files are still read
export const HUMAN = Object.freeze({ type: 'human' });
export const botSide = bot => ({ type: 'bot', bot: { name: bot.name, elo: bot.elo, avatar: bot.avatar } });

// Origen de la partida: las importadas (chess.com, Lichess, PGN) nunca se sobrescriben
export const SOURCES = ['manual', 'bot', 'custom', 'import'];

/** Identificador único, válido como nombre de archivo (letras minúsculas, números y guiones). */
export function newId(now = Date.now()) {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Clave de una posición (sin contadores de jugadas): la misma posición comparte análisis. */
export const positionKey = fen => fen.split(' ').slice(0, 4).join(' ');

const toMove = uci => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
const touch = (game, changes, now = Date.now()) => ({ ...game, ...changes, updatedAt: now });

/**
 * Crea una partida. `moves` (opcional) es una lista de jugadas en notación UCI ("e2e4").
 * `clocks` (opcional, partidas importadas): segundos que le quedaban a quien movió tras cada
 * jugada; se guardan en cada jugada como `clock`.
 * Lanza un error si la posición inicial o alguna jugada no son válidas.
 */
export function createGame({
  startFen = START_FEN, sides = { w: HUMAN, b: HUMAN }, source = 'manual', headers = {},
  moves = [], clocks = [], id = newId(), now = Date.now(),
} = {}) {
  new Chess(startFen); // valida la posición
  if (!SOURCES.includes(source)) throw new Error(`Origen desconocido: ${source}`);
  let game = {
    version: VERSION, id, createdAt: now, updatedAt: now, source, title: null,
    startFen, moves: [], headers: { ...headers }, sides: { w: sides.w, b: sides.b }, sideChanges: [],
    result: null, analysis: { positions: {} }, summary: null,
  };
  for (const uci of moves) game = addMove(game, uci, { now });
  if (clocks.some(c => Number.isFinite(c))) {
    game = { ...game, moves: game.moves.map((m, i) => (Number.isFinite(clocks[i]) ? { ...m, clock: clocks[i] } : m)) };
  }
  return game;
}

/** Segundos de reloj tras cada jugada (null donde no hay). Lista vacía si la partida no tiene reloj. */
export const gameClocks = game => (game.moves.some(m => m.clock != null) ? game.moves.map(m => m.clock ?? null) : []);

// Reproducir las jugadas es lo más costoso: se guarda el resultado por lista de jugadas
const replayCache = new WeakMap();

/** Jugadas con todo lo que necesita la interfaz: { san, uci, from, to, color, fen } (fen = después). */
export function replay(game) {
  const cached = replayCache.get(game.moves);
  if (cached) return cached;
  const chess = new Chess(game.startFen);
  const out = game.moves.map(({ uci }) => {
    const m = chess.move(toMove(uci));
    return { san: m.san, uci, from: m.from, to: m.to, color: m.color, fen: m.after };
  });
  replayCache.set(game.moves, out);
  return out;
}

/** FEN de la posición tras `ply` jugadas (0 = posición inicial). */
export const fenAt = (game, ply) => (ply === 0 ? game.startFen : replay(game)[ply - 1].fen);

/** Todas las posiciones de la partida, de la inicial a la última. */
export const positions = game => [game.startFen, ...replay(game).map(m => m.fen)];

export const turnAt = (game, ply = game.moves.length) => fenAt(game, ply).split(' ')[1];

/** ¿Se puede reemplazar la continuación al jugar otra cosa desde una posición anterior? */
export const canOverwrite = game => game.source !== 'import';

/**
 * Juega `uci` en la posición tras `atPly` jugadas (por defecto, al final).
 * Si había otra continuación, la reemplaza (salvo en partidas importadas, que lanzan un error:
 * ahí la interfaz debe abrir una variante). Repetir la jugada que ya estaba no cambia nada.
 */
export function addMove(game, uci, { atPly = game.moves.length, now = Date.now() } = {}) {
  if (atPly < 0 || atPly > game.moves.length) throw new Error(`No existe la posición ${atPly}`);
  if (game.moves[atPly]?.uci === uci) return game;
  if (atPly < game.moves.length && !canOverwrite(game)) {
    throw new Error('Las partidas importadas no se sobrescriben: juega la variante aparte');
  }
  const chess = new Chess(fenAt(game, atPly));
  let m;
  try { m = chess.move(toMove(uci)); } catch { m = null; }
  if (!m) throw new Error(`Jugada ilegal: ${uci}`);
  const moves = [...game.moves.slice(0, atPly), { san: m.san, uci: m.from + m.to + (m.promotion || '') }];
  // Si se cortó la partida, ya no vale el resultado ni los cambios de bot posteriores
  const sideChanges = game.sideChanges.filter(c => c.ply <= atPly);
  return touch(game, { moves, result: atPly < game.moves.length ? null : game.result, sideChanges }, now);
}

/** Deshace las últimas `n` jugadas. */
export function undoMoves(game, n = 1, now = Date.now()) {
  const keep = Math.max(0, game.moves.length - n);
  if (keep === game.moves.length) return game;
  return touch(game, {
    moves: game.moves.slice(0, keep),
    result: null,
    sideChanges: game.sideChanges.filter(c => c.ply <= keep),
  }, now);
}

const sameSide = (x, y) => x.type === y.type && (x.type === 'human' || (x.bot.name === y.bot.name && x.bot.elo === y.bot.elo));

/** Cambia quién lleva un lado desde la jugada actual (queda registrado en la misma partida). */
export function setSide(game, color, side, now = Date.now()) {
  if (sameSide(game.sides[color], side)) return game;
  return touch(game, {
    sides: { ...game.sides, [color]: side },
    sideChanges: [...game.sideChanges, { ply: game.moves.length, color, side }],
  }, now);
}

/** result: '1-0' | '0-1' | '1/2-1/2' | null; reason: texto para mostrar ("Jaque mate", "Te rendiste"...). */
export const setResult = (game, result, reason = null, now = Date.now()) => touch(game, { result: result ? { result, reason } : null }, now);

/** Why a game ended, stored as a code that each UI language translates. */
export const END_REASONS = ['checkmate', 'resigned', 'stalemate', 'insufficient-material', 'repetition', 'fifty-moves', 'timeout', 'agreement', 'draw'];

/** End reason of a finished position (chess.js instance), or null if the game goes on. */
export function endReason(chess) {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isInsufficientMaterial()) return 'insufficient-material';
  if (chess.isThreefoldRepetition()) return 'repetition';
  if (chess.isDrawByFiftyMoves?.()) return 'fifty-moves';
  if (chess.isDraw()) return 'draw';
  return null;
}

// Version 1 stored the reason as Spanish text; known texts become codes (unknown ones are kept)
const LEGACY_REASONS = {
  'Jaque mate': 'checkmate',
  'Te rendiste': 'resigned',
  'Tablas por rey ahogado': 'stalemate',
  'Tablas por material insuficiente': 'insufficient-material',
  'Tablas por triple repetición': 'repetition',
  'Tablas': 'draw',
};
export const legacyReason = reason => (typeof reason === 'string' && LEGACY_REASONS[reason.split(' — ')[0]]) || reason || null;
export const setTitle = (game, title, now = Date.now()) => touch(game, { title: title?.trim() || null }, now);

// ------------------------------------------------------------------ Análisis guardado por posición

const trimResult = r => ({
  score: r.score ?? null, best: r.best ?? null, pv: (r.pv || []).slice(0, 12),
  second: r.second ?? null, secondMove: r.secondMove ?? null,
});

/** Guarda el análisis de varias posiciones: [{ fen, result }] a la profundidad `depth`. */
export function recordAnalysis(game, entries, depth, now = Date.now()) {
  const stored = { ...game.analysis.positions };
  for (const { fen, result } of entries) {
    const key = positionKey(fen);
    if ((stored[key]?.depth ?? -1) <= depth) stored[key] = { ...trimResult(result), depth };
  }
  return touch(game, { analysis: { ...game.analysis, positions: stored } }, now);
}

/** Posiciones que faltan analizar (o que se analizaron a menos profundidad): [{ index, fen }]. */
export function pendingAnalysis(game, depth) {
  const seen = new Set();
  return positions(game).map((fen, index) => ({ index, fen })).filter(({ fen }) => {
    const key = positionKey(fen);
    if (seen.has(key)) return false; // una posición repetida se analiza una sola vez
    seen.add(key);
    return (game.analysis.positions[key]?.depth ?? -1) < depth;
  });
}

/** Resultados alineados con las posiciones de la partida (undefined donde falta), para analyzeGame. */
export const analysisResults = game => positions(game).map(fen => game.analysis.positions[positionKey(fen)]);

/** ¿Está analizada toda la partida (a cualquier profundidad)? */
export const isFullyAnalyzed = game => analysisResults(game).every(Boolean);

// ------------------------------------------------------------------ Nombres y resumen para el historial

export function sideName(game, color) {
  const header = game.headers[color === 'w' ? 'White' : 'Black'];
  const side = game.sides[color];
  if (side.type === 'bot') return `${side.bot.name} (${side.bot.elo === 'max' ? 'máx' : side.bot.elo})`;
  if (header && header !== '?') return header;
  return 'Tú';
}

/** Enlace de origen de una partida importada (chess.com: Link; Lichess: Site), para no importarla dos veces. */
export function sourceLink(game) {
  const link = game.headers.Link || game.headers.Site;
  return typeof link === 'string' && /^https?:\/\//.test(link) ? link.replace(/[?#].*$/, '') : null;
}

// Hash corto de un texto (para reconocer una partida importada que no trae enlace)
function hash(str) {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822507);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/**
 * Clave que identifica una partida importada, para no guardarla dos veces: su enlace o, si no
 * tiene (archivos descargados de chess.com), jugadores, fecha y jugadas. null si no es importada.
 */
export function importKey(game) {
  if (game.source !== 'import') return null;
  const link = sourceLink(game);
  if (link) return link;
  const h = game.headers;
  return `pgn:${hash([h.White, h.Black, h.Date || h.UTCDate, h.EndDate, h.EndTime || h.UTCTime, h.Result, game.startFen, game.moves.map(m => m.uci).join(' ')].join('|'))}`;
}

/** Fecha en que se jugó una partida importada ("2024-03-08"), si el PGN la trae. */
export function playedDate(game) {
  const d = game.headers.Date || game.headers.UTCDate;
  const m = typeof d === 'string' && d.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function defaultTitle(game) {
  if (game.source === 'custom' && !game.moves.length) return 'Posición personalizada';
  return `${sideName(game, 'w')} vs ${sideName(game, 'b')}`;
}

/**
 * Resumen que muestra el panel de historial. accuracy: { w, b } de la revisión, si la hay.
 * Se guarda dentro de la partida para que listar el historial no tenga que reprocesar nada.
 */
export function withSummary(game, { accuracy = null, opening = null } = {}) {
  return {
    ...game,
    summary: {
      title: game.title || defaultTitle(game),
      white: sideName(game, 'w'),
      black: sideName(game, 'b'),
      source: game.source,
      moves: game.moves.length,
      result: game.result?.result ?? null,
      accuracy: accuracy && accuracy.w != null ? { w: +accuracy.w.toFixed(1), b: +accuracy.b.toFixed(1) } : null,
      opening,
      custom: game.startFen !== START_FEN,
      link: sourceLink(game),
      key: importKey(game),
      played: playedDate(game),
      mine: game.mine ?? null,
    },
  };
}

/** Lee una partida guardada, comprobando que esté completa y que sus jugadas sean legales. */
export function parseGame(data) {
  if (!data || typeof data !== 'object') throw new Error('Partida vacía');
  if (data.version !== VERSION && data.version !== 1) throw new Error(`Versión de partida desconocida: ${data.version}`);
  if (typeof data.id !== 'string' || !data.id) throw new Error('Partida sin id');
  if (!Array.isArray(data.moves)) throw new Error('Partida sin jugadas');
  const game = {
    ...data,
    version: VERSION,
    result: data.result ? { ...data.result, reason: legacyReason(data.result.reason) } : null,
    headers: data.headers || {},
    sideChanges: data.sideChanges || [],
    analysis: { positions: data.analysis?.positions || {} },
  };
  replay(game); // lanza un error si alguna jugada es ilegal
  return game;
}
