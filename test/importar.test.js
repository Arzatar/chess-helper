// Importar varias partidas a la vez (public/js/importar.js) y reconocer las que ya estaban.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitPgn, countGames, gameFromPgn, ownerOf, colorOf } from '../public/js/importar.js';
import { importKey, playedDate, withSummary, createGame } from '../public/js/partida.js';

// Como el archivo que descarga chess.com con todas las partidas: sin enlace ni relojes
const pgn = (white, black, date, moves, result = '*') => `[Event "Live Chess"]
[Site "Chess.com"]
[Date "${date}"]
[Round "-"]
[White "${white}"]
[Black "${black}"]
[Result "${result}"]
[TimeControl "600"]
[EndTime "3:48:22 GMT+0000"]

${moves} ${result}`;

const FILE = [
  pgn('Ana', 'Rival1', '2024.03.08', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6\n4. Ng5 d5', '1-0'),
  pgn('Rival2', 'Ana', '2024.05.01', '1. d4 d5 2. c4 e6', '0-1'),
  pgn('Ana', 'Rival1', '2025.01.20', '1. f3 e5 2. g4 Qh4#', '0-1'),
].join('\n\n') + '\n';

test('separa un archivo en sus partidas', () => {
  const games = splitPgn(FILE);
  assert.equal(games.length, 3);
  assert.equal(countGames(FILE), 3);
  assert.match(games[0], /^\[Event "Live Chess"\][\s\S]*4\. Ng5 d5 1-0$/); // la jugada partida en dos líneas sigue junta
  assert.match(games[2], /Qh4# 0-1$/);
  // Con saltos de línea de Windows y líneas en blanco de más
  assert.equal(splitPgn(FILE.replace(/\n/g, '\r\n') + '\r\n\r\n').length, 3);
  // Una partida sin encabezados es una sola
  assert.deepEqual(splitPgn('1. e4 e5 2. Nf3 *'), ['1. e4 e5 2. Nf3 *']);
  assert.deepEqual(splitPgn('  \n '), []);
});

test('cada partida del archivo se convierte en una Partida importada', () => {
  const games = splitPgn(FILE).map(p => gameFromPgn(p));
  assert.deepEqual(games.map(g => g.moves.length), [8, 4, 4]);
  assert.ok(games.every(g => g.source === 'import'));
  assert.equal(games[2].headers.Result, '0-1');
  assert.throws(() => gameFromPgn('1. e4 e5 2. Ke3 Ke6 3. Kxe6 *')); // jugada ilegal
});

test('el dueño del archivo es el que juega en todas, y se sabe con qué color', () => {
  const games = splitPgn(FILE).map(p => gameFromPgn(p));
  assert.equal(ownerOf(games), 'ana');
  assert.deepEqual(games.map(g => colorOf(g, 'Ana')), ['w', 'b', 'w']);
  assert.equal(ownerOf(games.slice(0, 1)), null); // con una sola no se puede saber
  const others = [gameFromPgn(pgn('A', 'B', '2024.01.01', '1. e4')), gameFromPgn(pgn('C', 'D', '2024.01.01', '1. d4'))];
  assert.equal(ownerOf(others), null);
});

test('la misma partida importada dos veces tiene la misma clave', () => {
  const [a, b, c] = splitPgn(FILE);
  assert.equal(importKey(gameFromPgn(a)), importKey(gameFromPgn(a)));
  const keys = new Set([a, b, c].map(p => importKey(gameFromPgn(p))));
  assert.equal(keys.size, 3);
  assert.match(importKey(gameFromPgn(a)), /^pgn:[a-z0-9]+$/);
  // Mismas jugadas en otra fecha: es otra partida
  assert.notEqual(importKey(gameFromPgn(c)), importKey(gameFromPgn(c.replace('2025.01.20', '2025.01.21'))));
  // Con enlace, la clave es el enlace
  const linked = gameFromPgn(`[Link "https://www.chess.com/game/live/123?foo=1"]\n${a}`);
  assert.equal(importKey(linked), 'https://www.chess.com/game/live/123');
  // Las partidas propias no tienen clave
  assert.equal(importKey(createGame()), null);
});

test('el resumen del historial guarda la clave, la fecha de juego y el lado del dueño', () => {
  const g = { ...gameFromPgn(splitPgn(FILE)[1]), mine: 'b' };
  assert.equal(playedDate(g), '2024-05-01');
  const s = withSummary(g).summary;
  assert.equal(s.key, importKey(g));
  assert.equal(s.played, '2024-05-01');
  assert.equal(s.mine, 'b');
  assert.equal(playedDate(gameFromPgn('[Date "????.??.??"]\n\n1. e4 *')), null);
});
