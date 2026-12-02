// Regenerates test/fixtures/expected.json with what the review gives TODAY (category per move,
// accuracy and opening) for the reference games. Run it only on purpose, when a change to the
// review is intentional and already validated (for example, against chess.com):
//   node test/update-expected.mjs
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
writeFileSync(new URL('./fixtures/expected.json', import.meta.url), JSON.stringify(expected, null, 1) + '\n');
console.log('expected values updated for', REFERENCE_GAMES.join(', '));
