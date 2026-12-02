// Importing several games at once (public/js/import.js) and recognizing the ones already saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitPgn, countGames, gameFromPgn, ownerOf, colorOf } from '../public/js/import.js';
import { importKey, playedDate, withSummary, createGame } from '../public/js/game.js';

// Like the file chess.com downloads with all the games: no link and no clocks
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

test('splits a file into its games', () => {
  const games = splitPgn(FILE);
  assert.equal(games.length, 3);
  assert.equal(countGames(FILE), 3);
  assert.match(games[0], /^\[Event "Live Chess"\][\s\S]*4\. Ng5 d5 1-0$/); // the move split over two lines stays together
  assert.match(games[2], /Qh4# 0-1$/);
  // With Windows line breaks and extra blank lines
  assert.equal(splitPgn(FILE.replace(/\n/g, '\r\n') + '\r\n\r\n').length, 3);
  // A game without headers is a single one
  assert.deepEqual(splitPgn('1. e4 e5 2. Nf3 *'), ['1. e4 e5 2. Nf3 *']);
  assert.deepEqual(splitPgn('  \n '), []);
});

test('each game in the file becomes an imported game', () => {
  const games = splitPgn(FILE).map(p => gameFromPgn(p));
  assert.deepEqual(games.map(g => g.moves.length), [8, 4, 4]);
  assert.ok(games.every(g => g.source === 'import'));
  assert.equal(games[2].headers.Result, '0-1');
  assert.throws(() => gameFromPgn('1. e4 e5 2. Ke3 Ke6 3. Kxe6 *')); // illegal move
});

test('the owner of the file is the player in all games, with the color they played', () => {
  const games = splitPgn(FILE).map(p => gameFromPgn(p));
  assert.equal(ownerOf(games), 'ana');
  assert.deepEqual(games.map(g => colorOf(g, 'Ana')), ['w', 'b', 'w']);
  assert.equal(ownerOf(games.slice(0, 1)), null); // with a single game it cannot be known
  const others = [gameFromPgn(pgn('A', 'B', '2024.01.01', '1. e4')), gameFromPgn(pgn('C', 'D', '2024.01.01', '1. d4'))];
  assert.equal(ownerOf(others), null);
});

test('the same game imported twice has the same key', () => {
  const [a, b, c] = splitPgn(FILE);
  assert.equal(importKey(gameFromPgn(a)), importKey(gameFromPgn(a)));
  const keys = new Set([a, b, c].map(p => importKey(gameFromPgn(p))));
  assert.equal(keys.size, 3);
  assert.match(importKey(gameFromPgn(a)), /^pgn:[a-z0-9]+$/);
  // Same moves on another date: it is another game
  assert.notEqual(importKey(gameFromPgn(c)), importKey(gameFromPgn(c.replace('2025.01.20', '2025.01.21'))));
  // With a link, the key is the link
  const linked = gameFromPgn(`[Link "https://www.chess.com/game/live/123?foo=1"]\n${a}`);
  assert.equal(importKey(linked), 'https://www.chess.com/game/live/123');
  // Your own games have no key
  assert.equal(importKey(createGame()), null);
});

test('the history summary keeps the key, the date played, the players and the owner\'s side', () => {
  const g = { ...gameFromPgn(splitPgn(FILE)[1]), mine: 'b' };
  assert.equal(playedDate(g), '2024-05-01');
  const s = withSummary(g).summary;
  assert.equal(s.key, importKey(g));
  assert.equal(s.played, '2024-05-01');
  assert.equal(s.mine, 'b');
  assert.equal(s.title, null);
  assert.deepEqual([s.white, s.black], ['Rival2', 'Ana']);
  assert.equal(playedDate(gameFromPgn('[Date "????.??.??"]\n\n1. e4 *')), null);
});
