// Game model (public/js/game.js).
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, addMove, undoMoves, setSide, setResult, setTitle, replay, fenAt, positions, turnAt,
  canOverwrite, recordAnalysis, pendingAnalysis, analysisResults, isFullyAnalyzed, withSummary,
  parseGame, defaultTitle, sideName, playerName, botSide, HUMAN, START_FEN, positionKey, sourceLink,
} from '../public/js/game.js';

const BRUNO = botSide({ name: 'Bruno', elo: 1000, avatar: 'B' });
const CLARA = botSide({ name: 'Clara', elo: 1350, avatar: 'C' });
const STOCKFISH = botSide({ name: 'Stockfish', elo: 'max', avatar: 'S' });
const play = (game, ...ucis) => ucis.reduce((g, u) => addMove(g, u), game);
const fakeResult = fen => ({ score: { cp: fen.length }, best: 'e2e4', pv: ['e2e4'] });

test('create from the starting position or a custom one', () => {
  const g = createGame();
  assert.equal(g.startFen, START_FEN);
  assert.equal(g.moves.length, 0);
  assert.ok(/^[a-z0-9-]+$/.test(g.id));
  const fen = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 1';
  const c = createGame({ startFen: fen, source: 'custom' });
  assert.equal(c.startFen, fen);
  assert.equal(turnAt(c), 'b');
  setLanguage('en');
  assert.equal(defaultTitle(c), 'Custom position');
  setLanguage('es');
  assert.equal(defaultTitle(c), 'Posición personalizada');
});

test('invalid positions or moves are rejected', () => {
  assert.throws(() => createGame({ startFen: 'this is not a fen' }));
  assert.throws(() => createGame({ source: 'other' }));
  assert.throws(() => addMove(createGame(), 'e2e5'), /Illegal move/);
  assert.throws(() => addMove(createGame(), 'e2e4', { atPly: 3 }));
});

test('moves: notation, positions, and the original game does not change', () => {
  const g0 = createGame();
  const g = play(g0, 'e2e4', 'e7e5', 'g1f3');
  assert.equal(g0.moves.length, 0);
  assert.equal(g.id, g0.id);
  assert.deepEqual(replay(g).map(m => m.san), ['e4', 'e5', 'Nf3']);
  assert.equal(positions(g).length, 4);
  assert.equal(fenAt(g, 0), START_FEN);
  assert.equal(turnAt(g), 'b');
  // promotion: stored with the piece
  const p = createGame({ startFen: '8/P6k/8/8/8/8/8/K7 w - - 0 1', source: 'custom' });
  assert.equal(addMove(p, 'a7a8q').moves[0].san, 'a8=Q');
  assert.equal(addMove(p, 'a7a8q').moves[0].uci, 'a7a8q');
});

test('in your games, playing something else from an earlier move replaces the continuation', () => {
  const g = setResult(play(createGame({ sides: { w: HUMAN, b: BRUNO }, source: 'bot' }), 'e2e4', 'e7e5', 'g1f3', 'b8c6'), '1-0', 'resigned');
  const same = addMove(g, 'g1f3', { atPly: 2 });
  assert.equal(same, g, 'repeating the move that was already there changes nothing');
  const alt = addMove(g, 'f1c4', { atPly: 2 });
  assert.deepEqual(replay(alt).map(m => m.san), ['e4', 'e5', 'Bc4']);
  assert.equal(alt.result, null, 'cutting the game clears the result');
  assert.equal(alt.id, g.id);
});

test('imported games are not overwritten: a variation has to be opened', () => {
  const g = createGame({ source: 'import', moves: ['e2e4', 'e7e5'] });
  assert.equal(canOverwrite(g), false);
  assert.throws(() => addMove(g, 'd7d5', { atPly: 1 }), /Imported games/);
  assert.equal(addMove(g, 'g1f3').moves.length, 3, 'adding at the end is allowed');
});

test('undo moves', () => {
  const g = undoMoves(play(createGame(), 'e2e4', 'e7e5', 'g1f3'), 2);
  assert.deepEqual(replay(g).map(m => m.san), ['e4']);
  assert.equal(undoMoves(g, 0), g);
});

test('changing bots in the middle of a game is recorded in the same game', () => {
  let g = createGame({ sides: { w: HUMAN, b: BRUNO }, source: 'bot' });
  g = play(g, 'e2e4', 'e7e5');
  g = setSide(g, 'b', CLARA);
  g = play(g, 'g1f3', 'b8c6');
  assert.equal(g.sides.b.bot.name, 'Clara');
  assert.deepEqual(g.sideChanges.map(c => [c.ply, c.color, c.side.bot.name]), [[2, 'b', 'Clara']]);
  assert.equal(setSide(g, 'b', CLARA), g, 'choosing the same bot records nothing');
  // Going back before the change drops it
  assert.equal(undoMoves(g, 3).sideChanges.length, 0);
});

test('incremental analysis: only asks for what is missing', () => {
  let g = play(createGame(), 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5');
  assert.equal(pendingAnalysis(g, 18).length, 6);
  g = recordAnalysis(g, pendingAnalysis(g, 18).map(({ fen }) => ({ fen, result: fakeResult(fen) })), 18);
  assert.ok(isFullyAnalyzed(g));
  assert.equal(pendingAnalysis(g, 18).length, 0);
  // Playing on: only the new positions
  g = play(g, 'a7a6', 'b5a4');
  assert.deepEqual(pendingAnalysis(g, 18).map(p => p.index), [6, 7]);
  // Asking for more depth asks for all of them again
  assert.equal(pendingAnalysis(g, 20).length, 8);
  // A shallower analysis does not overwrite a deeper one
  const fen = fenAt(g, 1);
  const shallow = recordAnalysis(g, [{ fen, result: { score: { cp: 999 } } }], 10);
  assert.equal(analysisResults(shallow)[1].depth, 18);
  // The results stay aligned with the positions
  assert.equal(analysisResults(g).length, 8);
  assert.equal(analysisResults(g)[7], undefined);
});

test('a repeated position is analyzed only once', () => {
  const g = play(createGame(), 'g1f3', 'g8f6', 'f3g1', 'f6g8'); // back to the start
  assert.equal(positionKey(fenAt(g, 4)), positionKey(START_FEN));
  assert.equal(pendingAnalysis(g, 18).length, 4);
});

test('the analysis survives cutting and redoing moves (it is per position)', () => {
  let g = play(createGame({ source: 'bot', sides: { w: HUMAN, b: BRUNO } }), 'e2e4', 'e7e5', 'g1f3');
  g = recordAnalysis(g, positions(g).map(fen => ({ fen, result: fakeResult(fen) })), 18);
  g = addMove(g, 'f1c4', { atPly: 2 });
  assert.deepEqual(pendingAnalysis(g, 18).map(p => p.index), [3]);
});

test('player names: localized for display, plain in the saved data', () => {
  const g = createGame({ sides: { w: HUMAN, b: STOCKFISH }, source: 'bot' });
  setLanguage('en');
  assert.deepEqual([sideName(g, 'w'), sideName(g, 'b')], ['You', 'Stockfish (max)']);
  assert.equal(defaultTitle(g), 'You vs Stockfish (max)');
  setLanguage('es');
  assert.deepEqual([sideName(g, 'w'), sideName(g, 'b')], ['Tú', 'Stockfish (máx)']);
  assert.equal(defaultTitle(g), 'Tú vs Stockfish (máx)');
  // playerName does not depend on the language; null is you
  assert.deepEqual([playerName(g, 'w'), playerName(g, 'b')], [null, 'Stockfish (max)']);
  const imported = createGame({ source: 'import', headers: { White: 'Hikaru', Black: 'Magnus' } });
  assert.equal(defaultTitle(imported), 'Hikaru vs Magnus');
  assert.deepEqual([playerName(imported, 'w'), playerName(imported, 'b')], ['Hikaru', 'Magnus']);
  assert.equal(sideName(createGame({ source: 'import', headers: { White: '?' } }), 'w'), 'Tú');
});

test('summary for the history holds no interface text', () => {
  let g = play(createGame({ sides: { w: HUMAN, b: BRUNO }, source: 'bot' }), 'e2e4');
  g = withSummary(setResult(g, '0-1', 'resigned'), { accuracy: { w: 71.234, b: 80 } });
  const expected = {
    title: null, white: null, black: 'Bruno (1000)', source: 'bot', moves: 1,
    result: '0-1', accuracy: { w: 71.2, b: 80 }, opening: null, custom: false, link: null, key: null, played: null, mine: null,
  };
  assert.deepEqual(g.summary, expected);
  setLanguage('en');
  assert.deepEqual(withSummary(g, { accuracy: { w: 71.234, b: 80 } }).summary, expected, 'the same in every language');
  assert.equal(withSummary(setTitle(g, '  My game ')).summary.title, 'My game');
  assert.equal(withSummary(setTitle(g, '   ')).summary.title, null);
  const max = withSummary(createGame({ sides: { w: STOCKFISH, b: HUMAN }, source: 'bot' })).summary;
  assert.deepEqual([max.white, max.black], ['Stockfish (max)', null]);
});

test('source link of imported games (so they are not duplicated)', () => {
  const cc = createGame({ source: 'import', headers: { Site: 'Chess.com', Link: 'https://www.chess.com/game/live/123?move=0' } });
  assert.equal(sourceLink(cc), 'https://www.chess.com/game/live/123');
  assert.equal(withSummary(cc).summary.link, 'https://www.chess.com/game/live/123');
  assert.equal(sourceLink(createGame({ source: 'import', headers: { Site: 'https://lichess.org/abcd1234' } })), 'https://lichess.org/abcd1234');
  assert.equal(sourceLink(createGame({ headers: { Site: '?' } })), null);
});

test('saving and reading gives back the same game', () => {
  let g = play(createGame({ sides: { w: CLARA, b: HUMAN }, source: 'bot' }), 'd2d4', 'g8f6');
  g = withSummary(recordAnalysis(g, [{ fen: START_FEN, result: fakeResult(START_FEN) }], 18));
  const back = parseGame(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(back, g);
  assert.deepEqual(replay(back).map(m => m.san), ['d4', 'Nf6']);
});

test('reading damaged data fails with a clear message', () => {
  assert.throws(() => parseGame(null), /Empty game data/);
  assert.throws(() => parseGame({ version: 99, id: 'x', moves: [] }), /Unknown game version/);
  const g = createGame();
  assert.throws(() => parseGame({ ...JSON.parse(JSON.stringify(g)), moves: [{ uci: 'e2e5', san: '?' }] }));
});
