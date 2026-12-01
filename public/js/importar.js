// Importar partidas desde texto PGN: separar un archivo con muchas partidas, convertir cada una
// en una Partida y saber de quién es el archivo (el jugador que aparece en todas). Sin interfaz,
// para poder probarlo.
import { Chess } from 'chess.js';
import { createGame } from './partida.js';
import { readClocks } from './reloj.js';

const HEADER = /^\s*\[\w+\s+"/;

/** Separa un texto PGN en partidas (una por elemento). Un texto sin encabezados es una sola partida. */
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
    if (isHeader && hasMoves) flush(); // un encabezado después de jugadas empieza otra partida
    if (!isHeader && line.trim()) hasMoves = true;
    lines.push(line);
  }
  flush();
  return games;
}

/** Cuántas partidas hay en el texto (sin leerlas). */
export const countGames = text => splitPgn(text).length;

/** PGN de una partida → Partida importada (con relojes, si los tiene). Lanza un error si no es válido. */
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
 * Dueño de un grupo de partidas: el jugador que aparece en más de la mitad (en un archivo
 * descargado de chess.com, el titular de la cuenta). null si no hay uno claro.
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

/** Color con el que juega `name` en la partida ('w' | 'b'), o null. */
export function colorOf(game, name) {
  if (!name) return null;
  const lower = name.toLowerCase();
  return game.headers.White?.toLowerCase() === lower ? 'w' : game.headers.Black?.toLowerCase() === lower ? 'b' : null;
}
