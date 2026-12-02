// Clocks of imported games (public/js/clock.js) and how they travel through the game model.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { parseTimeControl, parseClock, readClocks, moveTimes, clocksAt, formatClock, formatSpent, pressureLimits, pressureText } from '../public/js/clock.js';
import { createGame, gameClocks, parseGame, addMove } from '../public/js/game.js';

// As chess.com exports them: 3 minutes + 2 s, clock after each move
const CHESSCOM = `[Event "Live Chess"]
[Site "Chess.com"]
[White "Alice"]
[Black "Bob"]
[Result "0-1"]
[TimeControl "180+2"]

1. e4 {[%clk 0:03:01.1]} 1... e5 {[%clk 0:03:01.5]} 2. Nf3 {[%clk 0:02:58.2]} 2... Nc6 {[%clk 0:02:41]}
3. Bc4 {[%clk 0:00:15.3]} 3... Nf6 {[%clk 0:02:30.4]} 4. Ng5 {[%clk 0:00:04.2]} 4... d5 {[%clk 0:02:20]} 0-1`;

// As Lichess exports them with clocks=true (spaces inside the braces)
const LICHESS = `[Event "Rated Blitz game"]
[TimeControl "300+0"]
[Result "*"]

1. d4 { [%clk 0:05:00] } 1... d5 { [%clk 0:04:58] } 2. c4 { [%clk 0:04:51] } *`;

const load = pgn => { const c = new Chess(); c.loadPgn(pgn); return c; };

test('reads the time control', () => {
  assert.deepEqual(parseTimeControl('180+2'), { daily: false, base: 180, inc: 2 });
  assert.deepEqual(parseTimeControl('600'), { daily: false, base: 600, inc: 0 });
  assert.deepEqual(parseTimeControl('1/259200'), { daily: true, base: null, inc: 0 });
  assert.equal(parseTimeControl('-'), null);
  assert.equal(parseTimeControl(undefined), null);
});

test('reads the clocks from the comments', () => {
  assert.equal(parseClock('[%clk 0:02:41]'), 161);
  assert.equal(parseClock('[%clk 0:00:04.2]'), 4.2);
  assert.equal(parseClock('[%clk 1:02:03]'), 3723);
  assert.equal(parseClock('[%clk 0:02:59.9][%timestamp 12]'), 179.9);
  assert.equal(parseClock('a note without a clock'), null);
  assert.deepEqual(readClocks(load(CHESSCOM)), [181.1, 181.5, 178.2, 161, 15.3, 150.4, 4.2, 140]);
  assert.deepEqual(readClocks(load(LICHESS)), [300, 298, 291]);
  assert.deepEqual(readClocks(load('1. e4 e5 2. Nf3 *')), [], 'no clocks');
});

test('time used per move and time pressure', () => {
  const tc = parseTimeControl('180+2');
  const t = moveTimes(readClocks(load(CHESSCOM)), tc);
  assert.equal(t[0].spent, 0.9, 'first move: 180 + 2 − 181.1');
  assert.equal(t[3].spent, 22.5, 'Nc6: 181.5 + 2 − 161');
  assert.equal(t[4].spent, 164.9, '3.Bc4: a long think');
  assert.equal(t[4].pressure, null, 'while thinking about 3.Bc4 there were still 2:58');
  assert.deepEqual(pressureLimits(tc), { low: 18, critical: 5.4 });
  assert.equal(t[6].before, 15.3);
  assert.equal(t[6].pressure, 'low', '4.Ng5 with 15 s out of 3 minutes');
  assert.equal(t[7].pressure, null);
  // Thinking about a move with 5 s or less (out of 3 minutes) is critical pressure
  const crit = moveTimes([181, 181, 5, 180, 4], tc);
  assert.equal(crit[2].pressure, null, 'that one was played with 181 s');
  assert.equal(crit[4].pressure, 'critical', 'the next one was thought about with 5 s');
});

test("each side's clock in any position", () => {
  const tc = parseTimeControl('180+2');
  const t = moveTimes(readClocks(load(CHESSCOM)), tc);
  assert.deepEqual(clocksAt(t, tc, 0), { w: 180, b: 180 });
  assert.deepEqual(clocksAt(t, tc, 3), { w: 178.2, b: 181.5 });
  assert.deepEqual(clocksAt(t, tc, 8), { w: 4.2, b: 140 });
  assert.deepEqual(clocksAt([], parseTimeControl('1/86400'), 0), { w: null, b: null }, 'correspondence games have no clock');
});

test('game that starts with Black', () => {
  const t = moveTimes([60, 59, 57], { base: 60, inc: 0 }, 'b');
  assert.equal(t[0].before, 60);
  assert.equal(t[1].before, 60, "White's first move uses the base time");
  assert.equal(t[2].spent, 3, "Black's second move: 60 − 57");
});

test('time formats in both languages', () => {
  for (const [lang, tenths, eight, spent, low, critical] of [
    ['en', '0:04.3', '0:08.5', '0.9 s', 'low on time', 'time trouble'],
    ['es', '0:04,3', '0:08,5', '0,9 s', 'poco tiempo', 'apuro de tiempo'],
  ]) {
    setLanguage(lang);
    assert.equal(formatClock(161), '2:41');
    assert.equal(formatClock(8.5), eight);
    assert.equal(formatClock(4.25), tenths);
    assert.equal(formatClock(3723), '1:02:03');
    assert.equal(formatSpent(0.9), spent);
    assert.equal(formatSpent(22.5), '23 s');
    assert.equal(formatSpent(164.9), '2:44');
    assert.equal(pressureText('low'), low);
    assert.equal(pressureText('critical'), critical);
    assert.equal(pressureText(null), '');
  }
});

test('clocks travel with the game when it is saved and opened', () => {
  const c = load(CHESSCOM);
  const hist = c.history({ verbose: true });
  const game = createGame({ source: 'import', headers: c.getHeaders(), moves: hist.map(m => m.from + m.to), clocks: readClocks(c) });
  assert.deepEqual(gameClocks(game), [181.1, 181.5, 178.2, 161, 15.3, 150.4, 4.2, 140]);
  const reopened = parseGame(JSON.parse(JSON.stringify(game)));
  assert.deepEqual(gameClocks(reopened), gameClocks(game));
  assert.equal(reopened.headers.TimeControl, '180+2');
  // A game of your own has no clock
  const own = addMove(createGame(), 'e2e4');
  assert.deepEqual(gameClocks(own), []);
});
