// Moving pieces in an imported game opens a variation: every move made on the board is recorded,
// shown and analyzed right away (it used to need a press of "Next" from the second move on).
import { Chess } from 'chess.js';
export default async ({ app, page, ok, sleep, seed }) => {
  const game = await seed('p6', { mine: 'w' });
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.click('#btnHistory'); await sleep(500);
  await page.$eval('.h-open', e => e.click()); await sleep(1200);
  // Go to an earlier position (as "Open the game at this move" does) and play three moves there
  await page.$eval('#moveList [data-ply="4"]', e => e.click()); await sleep(800);
  const fenOf = () => page.evaluate(() => document.querySelector('#pvLines')?.dataset.fen);
  async function click(sq) {
    const b = await (await page.$('cg-board')).boundingBox();
    const s = b.width / 8;
    const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
    await page.mouse.click(b.x + (f + 0.5) * s, b.y + (7 - r + 0.5) * s);
    await sleep(150);
  }
  const variation = () => page.$$eval('#variation [data-vply]', els => els.length).catch(() => 0);
  const firstLine = () => page.$eval('#pvLines', e => e.textContent.trim().slice(0, 60));
  // Three legal moves from that position (different from what was played in the game)
  const chess = new Chess(game.startFen);
  for (const m of game.moves.slice(0, 4)) chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] });
  const moves = [];
  for (let i = 0; i < 3; i++) {
    const m = chess.moves({ verbose: true }).filter(x => !x.promotion && x.from + x.to !== game.moves[4 + i]?.uci).at(-1);
    chess.move(m);
    moves.push([m.from, m.to]);
  }
  const seen = [];
  for (const [from, to] of moves) {
    const before = await firstLine();
    await click(from); await click(to);
    await sleep(2500);
    seen.push({ variation: await variation(), line: await firstLine(), changed: (await firstLine()) !== before });
  }
  ok(seen.every(s => s.changed), `the engine analyzes each new position at once (${seen.map(s => s.changed).join(', ')})`);
  ok(seen.map(s => s.variation).join(',') === '1,2,3' || seen[2].variation >= 3, `the variation records every move (${seen.map(s => s.variation).join(', ')})`);
  ok(game.moves.length === (await page.$$eval('#moveList [data-ply]', els => els.length)), 'the imported game itself is unchanged');
};
