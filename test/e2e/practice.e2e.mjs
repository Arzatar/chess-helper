// "Practicar": exercises from your own mistakes in analyzed games (seeded from the fixtures).
import { analyzeGame } from '../../public/js/eval.js';
import { replay, analysisResults, playedDate, sideName } from '../../public/js/partida.js';
import { exercisesFrom, dedupe } from '../../public/js/practica.js';

export default async ({ app, page, ok, sleep, seed, text }) => {
  // Two analyzed games, one played with each color
  const games = [await seed('p1', { mine: 'w', now: 1000 }), await seed('p3', { mine: 'b', now: 2000 })];
  // The same exercises the app computes, to know each one's solution
  const all = dedupe(games.flatMap(g => {
    const moves = replay(g), results = analysisResults(g);
    const info = analyzeGame({ startFen: g.startFen, moves, ratings: { w: +g.headers.WhiteElo, b: +g.headers.BlackElo } }, results, null).info;
    return exercisesFrom({ gameId: g.id, startFen: g.startFen, moves, results, info, colors: [g.mine] })
      .map(x => ({ ...x, opponent: sideName(g, x.color === 'w' ? 'b' : 'w'), when: playedDate(g) }));
  }));

  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  const current = async () => {
    const m = (await text('#practiceSource')).match(/contra (.+) · .+ · jugada (\d+)/);
    const color = await page.$eval('.cg-wrap', e => (e.classList.contains('orientation-black') ? 'b' : 'w'));
    return m && all.find(x => x.opponent === m[1] && x.moveNumber === +m[2] && x.color === color);
  };
  async function click(sq, color) {
    const box = await (await page.$('cg-board')).boundingBox();
    const size = box.width / 8;
    let file = sq.charCodeAt(0) - 97, rank = +sq[1] - 1;
    if (color === 'b') { file = 7 - file; rank = 7 - rank; }
    await page.mouse.click(box.x + (file + 0.5) * size, box.y + (7 - rank + 0.5) * size);
    await sleep(150);
  }
  const play = async (uci, color) => { await click(uci.slice(0, 2), color); await click(uci.slice(2, 4), color); };
  async function solve(ex) {
    for (let i = 0; i < ex.pv.length; i += 2) {
      await play(ex.pv[i], ex.color);
      await sleep(500);
      if (/Correcto/.test(await text('#practiceFeedback'))) return true;
      await page.waitForFunction(() => /Sigue: mate/.test(document.querySelector('#practiceFeedback').textContent), { timeout: 10000 }).catch(() => {});
    }
    await sleep(1500);
    return /Correcto/.test(await text('#practiceFeedback'));
  }

  // Open an analyzed game at a mistake first: its arrows must not follow into Practice
  await page.click('#btnHistory'); await sleep(500);
  await page.$eval('.h-open', e => e.click()); await sleep(1200);
  await page.keyboard.press('ArrowDown'); await sleep(800);
  // Drawn shapes only (the <defs> arrowhead markers are always there)
  const shapeCount = () => page.evaluate(() => [...document.querySelectorAll('svg.cg-shapes g *, svg.cg-custom-svgs g *')].filter(e => !e.closest('defs')).length);
  ok(await shapeCount() > 0, 'the analyzed game shows arrows/badges');
  await page.click('[data-view="practice"]');
  await page.waitForFunction(() => /^\d+ ejercicios/.test(document.querySelector('#practiceStats').textContent), { timeout: 60000 });
  ok((await text('#practiceStats')).startsWith(`${all.length} ejercicios`), `counts the exercises (${all.length})`);
  const ex = await current();
  ok(!!ex, `recognizes the exercise on screen (${ex?.id}, ${ex?.kind})`);
  await sleep(800);
  ok(await shapeCount() === 0, 'no arrows or badges from the game on the exercise board');

  // Hints
  await page.click('#btnPracticeHint'); await sleep(200);
  ok((await text('#practiceFeedback')).length > 10, 'first hint: what to look for');
  await page.click('#btnPracticeHint'); await sleep(200);
  ok(new RegExp(`pieza marcada en ${ex.best.slice(0, 2)}`).test(await text('#practiceFeedback')), 'second hint: which piece to move');

  // The move played in the game is wrong; the task text doesn't change meanwhile
  await play(ex.played, ex.color);
  await page.waitForFunction(() => document.querySelector('#practiceFeedback').classList.contains('bad'), { timeout: 30000 }).catch(() => {});
  ok(/✗ .*Prueba otra vez/.test(await text('#practiceFeedback')), 'the move from the game is rejected');
  ok(/Encuentra la mejor jugada/.test(await text('#practiceTask')), 'the task text stays the same while the wrong move is shown');
  await sleep(1800);

  // Solve it, then the next one at the first try
  ok(await solve(ex), `solved with ${ex.bestSan}`);
  ok(/volverá a aparecer/.test(await text('#practiceFeedback')), 'after a mistake it will come back');
  await page.click('#btnPracticeNext'); await sleep(500);
  const ex2 = await current();
  ok(ex2 && ex2.id !== ex.id, 'next shows another exercise');
  ok(await solve(ex2), 'solved at the first try');
  await sleep(800);
  const progress = (await (await fetch(`${app.base}/api/practica`)).json()).exercises;
  ok(progress[ex.id]?.streak === 0 && progress[ex2.id]?.streak === 1, 'the progress is saved');
  await page.click('#btnPracticeNext'); await sleep(500);
  ok((await current())?.id === ex.id, 'the failed exercise comes back first');
  await page.click('#btnPracticeSolution'); await sleep(300);
  ok(/La solución era/.test(await text('#practiceFeedback')), 'show solution');
};
