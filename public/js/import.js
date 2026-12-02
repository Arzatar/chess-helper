// Importing games from PGN text: splitting a file with many games, turning each one into a game
// (game.js) and finding out whose file it is (the player who appears in all of them). No UI, so it
// can be tested.
import { Chess } from 'chess.js';
import { createGame } from './game.js';
import { readClocks } from './clock.js';

const HEADER = /^\s*\[\w+\s+"/;

/** Splits a PGN text into games (one per element). A text without headers is a single game. */
export function splitPgn(text) {
  const games = [];
  let lines = [], hasMoves = false;
  const flush = () => {
    const pgn = lines.join('\n').trim();
    if (pgn) games.push(pgn);
    lines = [];
    hasMoves = false;
  };
  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    const isHeader = HEADER.test(line);
    if (isHeader && hasMoves) flush(); // a header after moves starts another game
    if (!isHeader && line.trim()) hasMoves = true;
    lines.push(line);
  }
  flush();
  return games;
}

/** How many games the text has (without reading them). */
export const countGames = text => splitPgn(text).length;

/** PGN of one game → imported game (with clocks, if it has them). Throws if it is not valid. */
export function gameFromPgn(pgn, { now = Date.now() } = {}) {
  const c = new Chess();
  c.loadPgn(pgn.trim());
  const hist = c.history({ verbose: true });
  return createGame({
    source: 'import',
    headers: c.getHeaders(),
    startFen: hist.length ? hist[0].before : c.fen(),
    moves: hist.map(m => m.from + m.to + (m.promotion || '')),
    clocks: readClocks(c),
    now,
  });
}

/**
 * Owner of a group of games: the player who appears in more than half of them (in a file
 * downloaded from chess.com, the account holder). null if there is no clear one.
 */
export function ownerOf(games) {
  if (games.length < 2) return null;
  const count = new Map();
  for (const g of games) {
    for (const name of new Set([g.headers.White, g.headers.Black])) {
      if (name && name !== '?') count.set(name.toLowerCase(), (count.get(name.toLowerCase()) || 0) + 1);
    }
  }
  const [best, n] = [...count].sort((a, b) => b[1] - a[1])[0] || [];
  return n > games.length / 2 ? best : null;
}

/** Color `name` plays in the game ('w' | 'b'), or null. */
export function colorOf(game, name) {
  if (!name) return null;
  const lower = name.toLowerCase();
  return game.headers.White?.toLowerCase() === lower ? 'w' : game.headers.Black?.toLowerCase() === lower ? 'b' : null;
}
