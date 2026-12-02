// Relojes de partidas importadas (public/js/reloj.js) y su paso por el modelo de partida.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { parseTimeControl, parseClock, readClocks, moveTimes, clocksAt, formatClock, formatSpent, pressureLimits } from '../public/js/clock.js';
import { createGame, gameClocks, parseGame, addMove } from '../public/js/game.js';

// These checks use the Spanish texts (until the tests cover both languages)
setLanguage('es');

// Como las exporta chess.com: 3 minutos + 2 s, reloj tras cada jugada
const CHESSCOM = `[Event "Live Chess"]
[Site "Chess.com"]
[White "Blancas"]
[Black "Negras"]
[Result "0-1"]
[TimeControl "180+2"]

1. e4 {[%clk 0:03:01.1]} 1... e5 {[%clk 0:03:01.5]} 2. Nf3 {[%clk 0:02:58.2]} 2... Nc6 {[%clk 0:02:41]}
3. Bc4 {[%clk 0:00:15.3]} 3... Nf6 {[%clk 0:02:30.4]} 4. Ng5 {[%clk 0:00:04.2]} 4... d5 {[%clk 0:02:20]} 0-1`;

// Como las exporta Lichess con clocks=true (espacios dentro de las llaves)
const LICHESS = `[Event "Rated Blitz game"]
[TimeControl "300+0"]
[Result "*"]

1. d4 { [%clk 0:05:00] } 1... d5 { [%clk 0:04:58] } 2. c4 { [%clk 0:04:51] } *`;

const load = pgn => { const c = new Chess(); c.loadPgn(pgn); return c; };

test('lee el control de tiempo', () => {
  assert.deepEqual(parseTimeControl('180+2'), { daily: false, base: 180, inc: 2 });
  assert.deepEqual(parseTimeControl('600'), { daily: false, base: 600, inc: 0 });
  assert.deepEqual(parseTimeControl('1/259200'), { daily: true, base: null, inc: 0 });
  assert.equal(parseTimeControl('-'), null);
  assert.equal(parseTimeControl(undefined), null);
});

test('lee los relojes de los comentarios', () => {
  assert.equal(parseClock('[%clk 0:02:41]'), 161);
  assert.equal(parseClock('[%clk 0:00:04.2]'), 4.2);
  assert.equal(parseClock('[%clk 1:02:03]'), 3723);
  assert.equal(parseClock('[%clk 0:02:59.9][%timestamp 12]'), 179.9);
  assert.equal(parseClock('una nota sin reloj'), null);
  assert.deepEqual(readClocks(load(CHESSCOM)), [181.1, 181.5, 178.2, 161, 15.3, 150.4, 4.2, 140]);
  assert.deepEqual(readClocks(load(LICHESS)), [300, 298, 291]);
  assert.deepEqual(readClocks(load('1. e4 e5 2. Nf3 *')), [], 'sin relojes');
});

test('tiempo usado por jugada y apuro de tiempo', () => {
  const tc = parseTimeControl('180+2');
  const t = moveTimes(readClocks(load(CHESSCOM)), tc);
  assert.equal(t[0].spent, 0.9, 'primera jugada: 180 + 2 − 181.1');
  assert.equal(t[3].spent, 22.5, 'Nc6: 181.5 + 2 − 161');
  assert.equal(t[4].spent, 164.9, '3.Bc4: se quedó pensando');
  assert.equal(t[4].pressure, null, 'al pensar 3.Bc4 todavía tenía 2:58');
  assert.deepEqual(pressureLimits(tc), { low: 18, critical: 5.4 });
  assert.equal(t[6].before, 15.3);
  assert.equal(t[6].pressure, 'low', '4.Ng5 con 15 s de 3 minutos');
  assert.equal(t[7].pressure, null);
  // Pensar una jugada con 5 s o menos (de 3 minutos) es apuro crítico
  const crit = moveTimes([181, 181, 5, 180, 4], tc);
  assert.equal(crit[2].pressure, null, 'al jugar esa tenía 181 s');
  assert.equal(crit[4].pressure, 'critical', 'la siguiente la pensó con 5 s');
});

test('reloj de cada bando en cualquier posición', () => {
  const tc = parseTimeControl('180+2');
  const t = moveTimes(readClocks(load(CHESSCOM)), tc);
  assert.deepEqual(clocksAt(t, tc, 0), { w: 180, b: 180 });
  assert.deepEqual(clocksAt(t, tc, 3), { w: 178.2, b: 181.5 });
  assert.deepEqual(clocksAt(t, tc, 8), { w: 4.2, b: 140 });
  assert.deepEqual(clocksAt([], parseTimeControl('1/86400'), 0), { w: null, b: null }, 'por correspondencia no hay reloj');
});

test('partida que empieza con las negras', () => {
  const t = moveTimes([60, 59, 57], { base: 60, inc: 0 }, 'b');
  assert.equal(t[0].before, 60);
  assert.equal(t[1].before, 60, 'la primera de las blancas usa el tiempo base');
  assert.equal(t[2].spent, 3, 'segunda de las negras: 60 − 57');
});

test('formatos de tiempo', () => {
  assert.equal(formatClock(161), '2:41');
  assert.equal(formatClock(4.25), '0:04,3');
  assert.equal(formatClock(3723), '1:02:03');
  assert.equal(formatSpent(0.9), '0,9 s');
  assert.equal(formatSpent(22.5), '23 s');
  assert.equal(formatSpent(164.9), '2:44');
});

test('los relojes viajan con la partida al guardarla y abrirla', () => {
  const c = load(CHESSCOM);
  const hist = c.history({ verbose: true });
  const game = createGame({ source: 'import', headers: c.getHeaders(), moves: hist.map(m => m.from + m.to), clocks: readClocks(c) });
  assert.deepEqual(gameClocks(game), [181.1, 181.5, 178.2, 161, 15.3, 150.4, 4.2, 140]);
  const reopened = parseGame(JSON.parse(JSON.stringify(game)));
  assert.deepEqual(gameClocks(reopened), gameClocks(game));
  assert.equal(reopened.headers.TimeControl, '180+2');
  // Una partida propia no tiene reloj
  const own = addMove(createGame(), 'e2e4');
  assert.deepEqual(gameClocks(own), []);
});
