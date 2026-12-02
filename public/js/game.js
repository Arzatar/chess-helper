// Game model: starting position, moves, who plays each side (you or a bot), bot changes in the
// middle of the game, result and analysis saved per position. No UI, so it can be tested. Every
// function returns a new game (the one received is not modified) and keeps its `id`: saving the
// same game several times never creates another one.
import { Chess } from 'chess.js';
import { t } from './i18n.js';

export const START_FEN = new Chess().fen();
export const VERSION = 2; // 2: result reasons are codes (1: Spanish text); version 1 files are still read
export const HUMAN = Object.freeze({ type: 'human' });
export const botSide = bot => ({ type: 'bot', bot: { name: bot.name, elo: bot.elo, avatar: bot.avatar } });

// Where the game comes from: imported ones (chess.com, Lichess, PGN) are never overwritten
export const SOURCES = ['manual', 'bot', 'custom', 'import'];

/** Unique id, valid as a file name (lowercase letters, digits and hyphens). */
export function newId(now = Date.now()) {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Key of a position (without move counters): the same position shares its analysis. */
export const positionKey = fen => fen.split(' ').slice(0, 4).join(' ');

const toMove = uci => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
const touch = (game, changes, now = Date.now()) => ({ ...game, ...changes, updatedAt: now });

/**
 * Creates a game. `moves` (optional) is a list of moves in UCI notation ("e2e4").
 * `clocks` (optional, imported games): seconds left to the player who moved after each move;
 * stored in each move as `clock`.
 * Throws if the starting position or any move is not valid.
 */
export function createGame({
  startFen = START_FEN, sides = { w: HUMAN, b: HUMAN }, source = 'manual', headers = {},
  moves = [], clocks = [], id = newId(), now = Date.now(),
} = {}) {
  new Chess(startFen); // validates the position
  if (!SOURCES.includes(source)) throw new Error(`Unknown game source: ${source}`);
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

/** Clock seconds after each move (null where there is none). Empty list if the game has no clock. */
export const gameClocks = game => (game.moves.some(m => m.clock != null) ? game.moves.map(m => m.clock ?? null) : []);

// Replaying the moves is the most expensive part: the result is cached per moves list
const replayCache = new WeakMap();

/** Moves with everything the UI needs: { san, uci, from, to, color, fen } (fen = after the move). */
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

/** FEN of the position after `ply` moves (0 = starting position). */
export const fenAt = (game, ply) => (ply === 0 ? game.startFen : replay(game)[ply - 1].fen);

/** Every position of the game, from the first to the last. */
export const positions = game => [game.startFen, ...replay(game).map(m => m.fen)];

export const turnAt = (game, ply = game.moves.length) => fenAt(game, ply).split(' ')[1];

/** Can the continuation be replaced by playing something else from an earlier position? */
export const canOverwrite = game => game.source !== 'import';

/**
 * Plays `uci` in the position after `atPly` moves (by default, at the end).
 * If there was another continuation, it is replaced (except in imported games, which throw: there
 * the UI must open a variation). Repeating the move that was already there changes nothing.
 */
export function addMove(game, uci, { atPly = game.moves.length, now = Date.now() } = {}) {
  if (atPly < 0 || atPly > game.moves.length) throw new Error(`No position ${atPly} in this game`);
  if (game.moves[atPly]?.uci === uci) return game;
  if (atPly < game.moves.length && !canOverwrite(game)) {
    throw new Error('Imported games are not overwritten: play the variation separately');
  }
  const chess = new Chess(fenAt(game, atPly));
  let m;
  try { m = chess.move(toMove(uci)); } catch { m = null; }
  if (!m) throw new Error(`Illegal move: ${uci}`);
  const moves = [...game.moves.slice(0, atPly), { san: m.san, uci: m.from + m.to + (m.promotion || '') }];
  // If the game was cut, the result and the later bot changes no longer apply
  const sideChanges = game.sideChanges.filter(c => c.ply <= atPly);
  return touch(game, { moves, result: atPly < game.moves.length ? null : game.result, sideChanges }, now);
}

/** Undoes the last `n` moves. */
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

/** Changes who plays a side from the current move on (recorded in the same game). */
export function setSide(game, color, side, now = Date.now()) {
  if (sameSide(game.sides[color], side)) return game;
  return touch(game, {
    sides: { ...game.sides, [color]: side },
    sideChanges: [...game.sideChanges, { ply: game.moves.length, color, side }],
  }, now);
}

/** result: '1-0' | '0-1' | '1/2-1/2' | null; reason: an END_REASONS code ('checkmate', 'resigned'…). */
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

// ------------------------------------------------------------------ Analysis saved per position

const trimResult = r => ({
  score: r.score ?? null, best: r.best ?? null, pv: (r.pv || []).slice(0, 12),
  second: r.second ?? null, secondMove: r.secondMove ?? null,
});

/** Saves the analysis of several positions: [{ fen, result }] at depth `depth`. */
export function recordAnalysis(game, entries, depth, now = Date.now()) {
  const stored = { ...game.analysis.positions };
  for (const { fen, result } of entries) {
    const key = positionKey(fen);
    if ((stored[key]?.depth ?? -1) <= depth) stored[key] = { ...trimResult(result), depth };
  }
  return touch(game, { analysis: { ...game.analysis, positions: stored } }, now);
}

/** Positions not analyzed yet (or analyzed at a lower depth): [{ index, fen }]. */
export function pendingAnalysis(game, depth) {
  const seen = new Set();
  return positions(game).map((fen, index) => ({ index, fen })).filter(({ fen }) => {
    const key = positionKey(fen);
    if (seen.has(key)) return false; // a repeated position is analyzed only once
    seen.add(key);
    return (game.analysis.positions[key]?.depth ?? -1) < depth;
  });
}

/** Results aligned with the game's positions (undefined where missing), for analyzeGame. */
export const analysisResults = game => positions(game).map(fen => game.analysis.positions[positionKey(fen)]);

/** Is the whole game analyzed (at any depth)? */
export const isFullyAnalyzed = game => analysisResults(game).every(Boolean);

// ------------------------------------------------------------------ Names and summary for the history

/**
 * Name of the player of a side, not localized: a bot is "Bruno (1000)" or "Stockfish (max)", an
 * imported player is the PGN header name; null when the side is you (the UI writes "You").
 */
export function playerName(game, color) {
  const header = game.headers[color === 'w' ? 'White' : 'Black'];
  const side = game.sides[color];
  if (side.type === 'bot') return `${side.bot.name} (${side.bot.elo})`;
  if (header && header !== '?') return header;
  return null;
}

/** Name of the player of a side as shown in the interface language ("You", "Stockfish (máx)"…). */
export function sideName(game, color) {
  const side = game.sides[color];
  if (side.type === 'bot') return `${side.bot.name} (${side.bot.elo === 'max' ? t('chess.bot.max') : side.bot.elo})`;
  return playerName(game, color) ?? t('common.you');
}

/** Source link of an imported game (chess.com: Link; Lichess: Site), so it is not imported twice. */
export function sourceLink(game) {
  const link = game.headers.Link || game.headers.Site;
  return typeof link === 'string' && /^https?:\/\//.test(link) ? link.replace(/[?#].*$/, '') : null;
}

// Short hash of a text (to recognize an imported game that has no link)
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
 * Key that identifies an imported game, so it is not saved twice: its link or, if it has none
 * (files downloaded from chess.com), players, date and moves. null if it is not imported.
 */
export function importKey(game) {
  if (game.source !== 'import') return null;
  const link = sourceLink(game);
  if (link) return link;
  const h = game.headers;
  return `pgn:${hash([h.White, h.Black, h.Date || h.UTCDate, h.EndDate, h.EndTime || h.UTCTime, h.Result, game.startFen, game.moves.map(m => m.uci).join(' ')].join('|'))}`;
}

/** Date an imported game was played ("2024-03-08"), if the PGN has it. */
export function playedDate(game) {
  const d = game.headers.Date || game.headers.UTCDate;
  const m = typeof d === 'string' && d.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Title shown when the game has none of its own, in the interface language: "You vs Bruno (1000)". */
export function defaultTitle(game) {
  if (game.source === 'custom' && !game.moves.length) return t('chess.game.customPosition');
  return t('chess.game.versus', { white: sideName(game, 'w'), black: sideName(game, 'b') });
}

/**
 * Summary shown by the history panel. accuracy: { w, b } from the analysis, if there is one.
 * It is stored inside the game so listing the history does not have to process anything again.
 * It holds no interface text, so it reads the same in every language:
 * - title: the game's own title, or null (the UI shows defaultTitle);
 * - white / black: playerName() ("Bruno (1000)", "Stockfish (max)", "Hikaru"), or null for you.
 */
export function withSummary(game, { accuracy = null, opening = null } = {}) {
  return {
    ...game,
    summary: {
      title: game.title || null,
      white: playerName(game, 'w'),
      black: playerName(game, 'b'),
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

/** Reads a saved game, checking that it is complete and its moves are legal. */
export function parseGame(data) {
  if (!data || typeof data !== 'object') throw new Error('Empty game data');
  if (data.version !== VERSION && data.version !== 1) throw new Error(`Unknown game version: ${data.version}`);
  if (typeof data.id !== 'string' || !data.id) throw new Error('Game without id');
  if (!Array.isArray(data.moves)) throw new Error('Game without moves');
  const game = {
    ...data,
    version: VERSION,
    result: data.result ? { ...data.result, reason: legacyReason(data.result.reason) } : null,
    headers: data.headers || {},
    sideChanges: data.sideChanges || [],
    analysis: { positions: data.analysis?.positions || {} },
  };
  replay(game); // throws if any move is illegal
  return game;
}
