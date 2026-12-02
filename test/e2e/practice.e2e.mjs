// Practice: exercises from your own mistakes in analyzed games (seeded from the fixtures).
import { analyzeGame } from '../../public/js/eval.js';
import { replay, analysisResults, playedDate, playerName } from '../../public/js/game.js';
import { exercisesFrom, dedupe } from '../../public/js/practice.js';
import { displaySan } from '../../public/js/notation.js';

export default async ({ app, page, ok, sleep, seed, text, lang, tr, pattern }) => {
  // Two analyzed games, one played with each color
  const games = [await seed('p1', { mine: 'w', now: 1000 }), await seed('p3', { mine: 'b', now: 2000 })];
  // The same exercises the app computes, to know each one's solution
  const all = dedupe(games.flatMap(g => {
    const moves = replay(g), results = analysisResults(g);
    const info = analyzeGame({ startFen: g.startFen, moves, ratings: { w: +g.headers.WhiteElo, b: +g.headers.BlackElo } }, results, null).info;
    return exercisesFrom({ gameId: g.id, startFen: g.startFen, moves, results, info, colors: [g.mine] })
      .map(x => ({ ...x, opponent: playerName(g, x.color === 'w' ? 'b' : 'w'), when: playedDate(g) }));
  }));
  const source = pattern('app.practice.source', { opponent: '(.+)', n: '(\\d+)' });

  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  const current = async () => {
    const m = (await text('#practiceSource')).match(source);
    const color = await page.$eval('.cg-wrap', e => (e.classList.contains('orientation-black') ? 'b' : 'w'));
    return m && all.find(x => x.opponent === m[1] && x.moveNumber === +m[2] && x.color === color);
  };
  const feedback = () => text('#practiceFeedback');
  async function click(sq, color) {
    const box = await (await page.$('cg-board')).boundingBox();
    const size = box.width / 8;
    let file = sq.charCodeAt(0) - 97, rank = +sq[1] - 1;
    if (color === 'b') { file = 7 - file; rank = 7 - rank; }
    await page.mouse.click(box.x + (file + 0.5) * size, box.y + (7 - rank + 0.5) * size);
    await sleep(150);
  }
  const play = async (uci, color) => { await click(uci.slice(0, 2), color); await click(uci.slice(2, 4), color); };
  const correct = tr('app.practice.correct');
  // "Good! Your opponent played … Keep going: mate in …" (the page waits for it with this pattern)
  const keepGoing = pattern('app.practice.opponentPlayed').source;
  async function solve(ex) {
    for (let i = 0; i < ex.pv.length; i += 2) {
      await play(ex.pv[i], ex.color);
      await sleep(500);
      if ((await feedback()).includes(correct)) return true;
      await page.waitForFunction(src => new RegExp(src).test(document.querySelector('#practiceFeedback').innerText), { timeout: 10000 }, keepGoing).catch(() => {});
    }
    await sleep(1500);
    return (await feedback()).includes(correct);
  }

  // Open an analyzed game at a mistake first: its arrows must not follow into Practice
  await page.click('#btnHistory'); await sleep(500);
  await page.$eval('.h-open', e => e.click()); await sleep(1200);
  await page.keyboard.press('ArrowDown'); await sleep(800);
  // Drawn shapes only (the <defs> arrowhead markers are always there)
  const shapeCount = () => page.evaluate(() => [...document.querySelectorAll('svg.cg-shapes g *, svg.cg-custom-svgs g *')].filter(e => !e.closest('defs')).length);
  ok(await shapeCount() > 0, 'the analyzed game shows arrows/badges');
  await page.click('[data-view="practice"]');
  await page.waitForFunction(() => document.querySelector('#practiceStats').dataset.total, { timeout: 60000 });
  ok(+(await page.$eval('#practiceStats', e => e.dataset.total)) === all.length, `counts the exercises (${all.length})`);
  ok(pattern('app.practice.stats', { count: all.length }, { anchored: true }).test(await text('#practiceStats')), 'and says so in words');
  const ex = await current();
  ok(!!ex, `recognizes the exercise on screen (${ex?.id}, ${ex?.kind})`);
  await sleep(800);
  ok(await shapeCount() === 0, 'no arrows or badges from the game on the exercise board');

  // Hints
  await page.click('#btnPracticeHint'); await sleep(200);
  ok((await feedback()).length > 10, 'first hint: what to look for');
  await page.click('#btnPracticeHint'); await sleep(200);
  ok(await feedback() === tr('app.practice.pieceHint', { square: ex.best.slice(0, 2) }), 'second hint: which piece to move');

  // The move played in the game is wrong; the task text doesn't change meanwhile
  await play(ex.played, ex.color);
  await page.waitForFunction(() => document.querySelector('#practiceFeedback').classList.contains('bad'), { timeout: 30000 }).catch(() => {});
  ok(pattern('app.practice.wrong', { text: '.+' }).test(await feedback()), 'the move from the game is rejected');
  ok((await text('#practiceTask')).endsWith(tr('app.practice.findBest')), 'the task text stays the same while the wrong move is shown');
  await sleep(1800);

  // Solve it, then the next one at the first try
  ok(await solve(ex), `solved with ${ex.bestSan}`);
  const shownBest = displaySan(ex.bestSan, { lang });
  ok(!ex.better || (await feedback()).includes(shownBest), `the explanation shows the move with this language's letters (${shownBest})`);
  ok((await feedback()).includes(tr('app.practice.comeBack')), 'after a mistake it will come back');
  await page.click('#btnPracticeNext'); await sleep(500);
  const ex2 = await current();
  ok(ex2 && ex2.id !== ex.id, 'next shows another exercise');
  ok(await solve(ex2), 'solved at the first try');
  await sleep(800);
  const progress = (await (await fetch(`${app.base}/api/practice`)).json()).exercises;
  ok(progress[ex.id]?.streak === 0 && progress[ex2.id]?.streak === 1, 'the progress is saved');
  await page.click('#btnPracticeNext'); await sleep(500);
  ok((await current())?.id === ex.id, 'the failed exercise comes back first');
  await page.click('#btnPracticeSolution'); await sleep(300);
  const shown = await feedback();
  ok(pattern('app.practice.solution').test(shown) || pattern('app.practice.solutionWhy').test(shown), 'show solution');

  // Show solution plays the whole line: for a mate in 2 or more, up to the mate
  const longMate = all.find(x => x.kind === 'mate' && x.mateIn >= 2);
  if (longMate) {
    await page.click('[data-group="mate"]'); await sleep(500);
    for (let i = 0; i < all.length && (await current())?.id !== longMate.id; i++) { await page.click('#btnPracticeNext'); await sleep(400); }
    if ((await current())?.id === longMate.id) {
      await page.click('#btnPracticeSolution');
      await sleep(1200 + longMate.mateIn * 2 * 900);
      ok(!!(await page.$('#practiceFeedback .solution-line')), `the whole solution is written (mate in ${longMate.mateIn})`);
      ok(!!(await page.$('cg-board square.check')), 'and played on the board up to the mate');
    } else ok(false, 'reach the mate exercise');
    await page.click('[data-group="all"]'); await sleep(400);
  }

  // Start over (with undo): every exercise is new again
  ok(!(await page.$eval('#btnPracticeReset', b => b.disabled)), 'Start over is available once there is progress');
  await page.click('#btnPracticeReset'); await sleep(800);
  ok(Object.keys((await (await fetch(`${app.base}/api/practice`)).json()).exercises).length === 0, 'Start over clears the progress');
  ok(!(await page.$eval('#practiceResetDone', e => e.classList.contains('hidden'))), 'and offers Undo');
  await page.click('#btnPracticeUndoReset'); await sleep(800);
  ok(Object.keys((await (await fetch(`${app.base}/api/practice`)).json()).exercises).length > 0, 'Undo brings the progress back');

  // Per game: the history says how many exercises each game has, and opens Practice with only those
  await page.click('#btnHistory');
  await page.waitForSelector('.history-item .h-practice', { timeout: 60000 });
  const perGame = await page.$$eval('.history-item', els => els.map(e => ({ id: e.dataset.id, label: e.querySelector('.h-practice')?.textContent.trim() })));
  const target = perGame.find(g => g.label);
  const expected = all.filter(x => x.gameId === target.id).length;
  ok(target.label.startsWith(`${expected} `) && target.label === tr('app.history.exercises', { count: expected, solved: target.label.match(/(\d+)$/)?.[1] }), `the history shows the exercises of a game ("${target.label}")`);
  await page.$eval(`.history-item[data-id="${target.id}"] .h-practice`, b => b.click());
  await sleep(1200);
  ok(!(await page.$eval('#practiceGame', e => e.classList.contains('hidden'))), 'Practice shows which game is being practiced');
  ok(+(await page.$eval('#practiceStats', e => e.dataset.total)) === expected, `only that game's exercises (${expected})`);
  const shownId = await page.$eval('#practiceSource', e => e.dataset.exercise);
  ok(all.find(x => x.id === shownId)?.gameId === target.id, 'the exercise is from that game');
  await page.click('#btnPracticeAllGames'); await sleep(800);
  ok(await page.$eval('#practiceGame', e => e.classList.contains('hidden')) && +(await page.$eval('#practiceStats', e => e.dataset.total)) === all.length, 'See all goes back to every exercise');
};
