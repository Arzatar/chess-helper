// Modelo de Partida (public/js/partida.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, addMove, undoMoves, setSide, setResult, setTitle, replay, fenAt, positions, turnAt,
  canOverwrite, recordAnalysis, pendingAnalysis, analysisResults, isFullyAnalyzed, withSummary,
  parseGame, defaultTitle, botSide, HUMAN, START_FEN, positionKey, sourceLink,
} from '../public/js/partida.js';

const BRUNO = botSide({ name: 'Bruno', elo: 1000, avatar: 'B' });
const CLARA = botSide({ name: 'Clara', elo: 1350, avatar: 'C' });
const play = (game, ...ucis) => ucis.reduce((g, u) => addMove(g, u), game);
const fakeResult = fen => ({ score: { cp: fen.length }, best: 'e2e4', pv: ['e2e4'] });

test('crear desde la posición inicial o una personalizada', () => {
  const g = createGame();
  assert.equal(g.startFen, START_FEN);
  assert.equal(g.moves.length, 0);
  assert.ok(/^[a-z0-9-]+$/.test(g.id));
  const fen = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 1';
  const c = createGame({ startFen: fen, source: 'custom' });
  assert.equal(c.startFen, fen);
  assert.equal(turnAt(c), 'b');
  assert.equal(defaultTitle(c), 'Posición personalizada');
});

test('posición o jugadas inválidas se rechazan', () => {
  assert.throws(() => createGame({ startFen: 'esto no es un fen' }));
  assert.throws(() => createGame({ source: 'otra' }));
  assert.throws(() => addMove(createGame(), 'e2e5'), /ilegal/);
  assert.throws(() => addMove(createGame(), 'e2e4', { atPly: 3 }));
});

test('jugadas: notación, posiciones y que la partida original no cambia', () => {
  const g0 = createGame();
  const g = play(g0, 'e2e4', 'e7e5', 'g1f3');
  assert.equal(g0.moves.length, 0);
  assert.equal(g.id, g0.id);
  assert.deepEqual(replay(g).map(m => m.san), ['e4', 'e5', 'Nf3']);
  assert.equal(positions(g).length, 4);
  assert.equal(fenAt(g, 0), START_FEN);
  assert.equal(turnAt(g), 'b');
  // coronación: se guarda con la pieza
  const p = createGame({ startFen: '8/P6k/8/8/8/8/8/K7 w - - 0 1', source: 'custom' });
  assert.equal(addMove(p, 'a7a8q').moves[0].san, 'a8=Q');
  assert.equal(addMove(p, 'a7a8q').moves[0].uci, 'a7a8q');
});

test('en tus partidas, jugar otra cosa desde atrás reemplaza la continuación', () => {
  const g = setResult(play(createGame({ sides: { w: HUMAN, b: BRUNO }, source: 'bot' }), 'e2e4', 'e7e5', 'g1f3', 'b8c6'), '1-0', 'prueba');
  const same = addMove(g, 'g1f3', { atPly: 2 });
  assert.equal(same, g, 'repetir la jugada que ya estaba no cambia nada');
  const alt = addMove(g, 'f1c4', { atPly: 2 });
  assert.deepEqual(replay(alt).map(m => m.san), ['e4', 'e5', 'Bc4']);
  assert.equal(alt.result, null, 'al cortar la partida se borra el resultado');
  assert.equal(alt.id, g.id);
});

test('en partidas importadas no se sobrescribe: hay que abrir una variante', () => {
  const g = createGame({ source: 'import', moves: ['e2e4', 'e7e5'] });
  assert.equal(canOverwrite(g), false);
  assert.throws(() => addMove(g, 'd7d5', { atPly: 1 }), /importadas/);
  assert.equal(addMove(g, 'g1f3').moves.length, 3, 'agregar al final sí se puede');
});

test('deshacer jugadas', () => {
  const g = undoMoves(play(createGame(), 'e2e4', 'e7e5', 'g1f3'), 2);
  assert.deepEqual(replay(g).map(m => m.san), ['e4']);
  assert.equal(undoMoves(g, 0), g);
});

test('cambiar de bot a mitad de partida queda registrado en la misma partida', () => {
  let g = createGame({ sides: { w: HUMAN, b: BRUNO }, source: 'bot' });
  g = play(g, 'e2e4', 'e7e5');
  g = setSide(g, 'b', CLARA);
  g = play(g, 'g1f3', 'b8c6');
  assert.equal(g.sides.b.bot.name, 'Clara');
  assert.deepEqual(g.sideChanges.map(c => [c.ply, c.color, c.side.bot.name]), [[2, 'b', 'Clara']]);
  assert.equal(setSide(g, 'b', CLARA), g, 'elegir el mismo bot no registra nada');
  // Volver antes del cambio lo descarta
  assert.equal(undoMoves(g, 3).sideChanges.length, 0);
});

test('análisis incremental: solo pide lo que falta', () => {
  let g = play(createGame(), 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5');
  assert.equal(pendingAnalysis(g, 18).length, 6);
  g = recordAnalysis(g, pendingAnalysis(g, 18).map(({ fen }) => ({ fen, result: fakeResult(fen) })), 18);
  assert.ok(isFullyAnalyzed(g));
  assert.equal(pendingAnalysis(g, 18).length, 0);
  // Seguir jugando: solo las posiciones nuevas
  g = play(g, 'a7a6', 'b5a4');
  assert.deepEqual(pendingAnalysis(g, 18).map(p => p.index), [6, 7]);
  // Pedir más profundidad vuelve a pedir todas
  assert.equal(pendingAnalysis(g, 20).length, 8);
  // Un análisis menos profundo no pisa uno más profundo
  const fen = fenAt(g, 1);
  const shallow = recordAnalysis(g, [{ fen, result: { score: { cp: 999 } } }], 10);
  assert.equal(analysisResults(shallow)[1].depth, 18);
  // Los resultados quedan alineados con las posiciones
  assert.equal(analysisResults(g).length, 8);
  assert.equal(analysisResults(g)[7], undefined);
});

test('una posición repetida se analiza una sola vez', () => {
  const g = play(createGame(), 'g1f3', 'g8f6', 'f3g1', 'f6g8'); // vuelve a la inicial
  assert.equal(positionKey(fenAt(g, 4)), positionKey(START_FEN));
  assert.equal(pendingAnalysis(g, 18).length, 4);
});

test('el análisis sobrevive a cortar y rehacer jugadas (es por posición)', () => {
  let g = play(createGame({ source: 'bot', sides: { w: HUMAN, b: BRUNO } }), 'e2e4', 'e7e5', 'g1f3');
  g = recordAnalysis(g, positions(g).map(fen => ({ fen, result: fakeResult(fen) })), 18);
  g = addMove(g, 'f1c4', { atPly: 2 });
  assert.deepEqual(pendingAnalysis(g, 18).map(p => p.index), [3]);
});

test('resumen para el historial', () => {
  let g = play(createGame({ sides: { w: HUMAN, b: BRUNO }, source: 'bot' }), 'e2e4');
  g = withSummary(setResult(g, '0-1', 'Te rendiste'), { accuracy: { w: 71.234, b: 80 } });
  assert.deepEqual(g.summary, {
    title: 'Tú vs Bruno (1000)', white: 'Tú', black: 'Bruno (1000)', source: 'bot', moves: 1,
    result: '0-1', accuracy: { w: 71.2, b: 80 }, opening: null, custom: false, link: null, key: null, played: null, mine: null,
  });
  assert.equal(withSummary(setTitle(g, '  Mi partida ')).summary.title, 'Mi partida');
  const imported = createGame({ source: 'import', headers: { White: 'Hikaru', Black: 'Magnus' } });
  assert.equal(defaultTitle(imported), 'Hikaru vs Magnus');
});

test('enlace de origen de partidas importadas (para no duplicarlas)', () => {
  const cc = createGame({ source: 'import', headers: { Site: 'Chess.com', Link: 'https://www.chess.com/game/live/123?move=0' } });
  assert.equal(sourceLink(cc), 'https://www.chess.com/game/live/123');
  assert.equal(withSummary(cc).summary.link, 'https://www.chess.com/game/live/123');
  assert.equal(sourceLink(createGame({ source: 'import', headers: { Site: 'https://lichess.org/abcd1234' } })), 'https://lichess.org/abcd1234');
  assert.equal(sourceLink(createGame({ headers: { Site: '?' } })), null);
});

test('guardar y leer devuelve la misma partida', () => {
  let g = play(createGame({ sides: { w: CLARA, b: HUMAN }, source: 'bot' }), 'd2d4', 'g8f6');
  g = withSummary(recordAnalysis(g, [{ fen: START_FEN, result: fakeResult(START_FEN) }], 18));
  const back = parseGame(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(back, g);
  assert.deepEqual(replay(back).map(m => m.san), ['d4', 'Nf6']);
});

test('leer datos dañados falla con un mensaje claro', () => {
  assert.throws(() => parseGame(null), /vacía/);
  assert.throws(() => parseGame({ version: 99, id: 'x', moves: [] }), /Versión/);
  const g = createGame();
  assert.throws(() => parseGame({ ...JSON.parse(JSON.stringify(g)), moves: [{ uci: 'e2e5', san: '?' }] }));
});
