// Regenera test/fixtures/esperados.json con lo que da HOY la revisión (categorías por jugada,
// precisión y apertura) para las partidas de referencia. Solo se corre a propósito, cuando un
// cambio en la revisión es intencional y ya se validó (por ejemplo, contra chess.com):
//   node test/actualizar-esperados.mjs
import { writeFileSync } from 'node:fs';
import { analyzeGame } from '../public/js/eval.js';
import { REFERENCE_GAMES, loadFixture, openingBook } from './helpers.js';

const book = openingBook();
const expected = {};
for (const id of REFERENCE_GAMES) {
  const { game, results } = loadFixture(id);
  const a = analyzeGame(game, results, book);
  expected[id] = {
    classes: a.info.map(i => i.cls),
    accuracy: { w: +a.accuracy.w.toFixed(1), b: +a.accuracy.b.toFixed(1) },
    opening: a.opening,
  };
}
writeFileSync(new URL('./fixtures/esperados.json', import.meta.url), JSON.stringify(expected, null, 1) + '\n');
console.log('esperados actualizados para', REFERENCE_GAMES.join(', '));
