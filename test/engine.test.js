// Parsing Stockfish's answers (server/engine.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInfo } from '../server/engine.js';

test('the score is converted to White\'s point of view', () => {
  const line = 'info depth 20 seldepth 28 multipv 2 score cp 35 nodes 1000 nps 500 time 2 pv e7e5 g1f3';
  assert.deepEqual(parseInfo(line, 'w').score, { cp: 35 });
  assert.deepEqual(parseInfo(line, 'b').score, { cp: -35 });
  const info = parseInfo(line, 'w');
  assert.equal(info.depth, 20);
  assert.equal(info.multipv, 2);
  assert.deepEqual(info.pv, ['e7e5', 'g1f3']);
});

test('mates: who wins and the distance', () => {
  assert.deepEqual(parseInfo('info depth 5 score mate 3 pv a1a8', 'b').score, { mate: -3, win: 'b' });
  assert.deepEqual(parseInfo('info depth 5 score mate -2 pv a1a8', 'w').score, { mate: -2, win: 'b' });
  // Position already mated: "mate 0" without a pv; the side to move loses
  assert.deepEqual(parseInfo('info depth 0 score mate 0', 'w').score, { mate: 0, win: 'b' });
});

test('lines without a score and partial bounds are ignored', () => {
  assert.equal(parseInfo('info depth 12 currmove e2e4 currmovenumber 1', 'w'), null);
  assert.equal(parseInfo('info depth 12 score cp 20 lowerbound pv e2e4', 'w'), null);
  assert.equal(parseInfo('bestmove e2e4', 'w'), null);
});
