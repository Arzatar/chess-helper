// Guided review of key moments (design.md §5.3): the compact summary, a full review with the
// keyboard only (Enter for the main action), a Retry with a wrong and a right move, the engine
// hidden while you look for the move, leaving and coming back, the filter and the end.
import { replay, analysisResults } from '../../public/js/game.js';

export default async ({ app, page, ok, sleep, seed, text, visible, tr, pattern }) => {
  // p6 played with White: key moments 3… (Black blunder), 4. (your miss), 4… (Black blunder),
  // 5. (your great move) and 28. (your miss: a mate in 1)
  const game = await seed('p6', { mine: 'w' });
  const moves = replay(game), results = analysisResults(game);

  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.click('#btnHistory'); await sleep(500);
  await page.$eval('.h-open', e => e.click()); await sleep(1200);

  // Compact summary in the place of "Analyze"
  ok(await visible('#keySummary'), 'the compact summary is shown once the game is analyzed');
  ok(await text('#btnKeyReview') === tr('app.keyReview.button', { count: 5 }), 'main button: review the 5 key moments');
  ok(await text('#keyBreakdown') === tr('app.keyReview.breakdownMine', { mine: 2, theirs: 2, great: 1 }), 'breakdown: yours, the opponent\'s and great moves');
  ok(!(await visible('#summaryCard')), 'the full summary stays closed');
  await page.click('#btnFullSummary'); await sleep(200);
  ok(await visible('#summaryCard'), '"See full summary" opens it');
  await page.click('#btnFullSummary'); await sleep(200);

  const heading = () => text('#keyReviewHeading');
  const body = () => text('#keyReviewBody');
  const enter = async () => { await page.keyboard.press('Enter'); await sleep(400); };
  const shapeCount = () => page.evaluate(() => [...document.querySelectorAll('svg.cg-shapes g *')].filter(e => !e.closest('defs')).length);
  const evalHidden = () => page.$eval('#evalbar', e => e.classList.contains('invisible'));
  const moveCount = () => page.$$eval('#moveList [data-ply]', els => els.length);
  const startMoves = await moveCount();

  // Keyboard only from here
  await page.focus('#btnKeyReview');
  await enter();
  ok(await visible('#keyReviewCard'), 'Enter starts the review');
  ok(!(await visible('#commentCard')), 'the review card takes the place of the comment');
  ok(await heading() === tr('app.keyReview.heading', { n: 1, total: 5 }), 'header: Review · 1 of 5');

  // 1. Opponent's blunder: explained at once, with the best move's arrow and Next as main action
  ok((await body()).includes(tr('app.keyReview.played.theirs', { move: '.' }).split(' ')[0]), 'an opponent\'s mistake says who played it');
  ok(await shapeCount() > 0, 'the arrows show right away for the opponent\'s mistake');
  ok(!(await page.$('#keyReviewButtons [data-act="retry"]')), 'no Retry for the opponent\'s mistake');
  await enter();

  // 2. Your miss: Retry is the main action
  ok(await heading() === tr('app.keyReview.heading', { n: 2, total: 5 }), 'Enter goes to the next moment');
  ok(!!(await page.$('#keyReviewButtons button.primary[data-act="retry"]')), 'your mistake offers Retry as the main action');
  await enter();
  ok((await body()).includes(tr('app.keyReview.find.w')), 'Retry: "Find a better move for White"');
  ok(await evalHidden(), 'while searching the evaluation bar is hidden');
  ok(await shapeCount() === 0, 'and there are no arrows');
  ok(await text('#pvLines') === tr('app.keyReview.hiddenEngine'), 'and no engine lines');
  const engineOn = () => page.$eval('#engineToggle', e => e.checked);
  if (await engineOn()) { await page.keyboard.press('l'); await sleep(300); } // turning it off is allowed
  await page.keyboard.press('l'); await sleep(300);
  ok(!(await engineOn()) && await evalHidden(), 'L does not turn the engine on');
  ok((await text('#toast')).includes(tr('app.keyReview.engineWaits')), 'and says why');

  // The move played in the game is wrong, then the engine's move is right
  async function click(sq) {
    const box = await (await page.$('cg-board')).boundingBox();
    const size = box.width / 8;
    const file = sq.charCodeAt(0) - 97, rank = +sq[1] - 1;
    await page.mouse.click(box.x + (file + 0.5) * size, box.y + (7 - rank + 0.5) * size);
    await sleep(150);
  }
  const play = async uci => { await click(uci.slice(0, 2)); await click(uci.slice(2, 4)); };
  await play(moves[6].uci);
  await page.waitForFunction(() => document.querySelector('#keyReviewBody .kr-wrong'), { timeout: 30000 }).catch(() => {});
  ok((await body()).includes(tr('app.keyReview.wrong')), 'the move from the game is rejected: "You can do better"');
  ok(await moveCount() === startMoves && !(await visible('#variation')), 'the wrong move is not added to the game');
  ok(await evalHidden(), 'still searching: no evaluation');
  await play(results[6].best);
  await sleep(400);
  ok((await body()).includes(tr('app.keyReview.right')), 'the best move: "Well played!"');
  await enter();

  // 3. Opponent's blunder again; 4. your great move
  ok(await heading() === tr('app.keyReview.heading', { n: 3, total: 5 }), 'moment 3');
  await enter();
  ok((await body()).includes(tr('app.keyReview.noun.great')), 'a great move is explained');
  ok(!(await page.$('#keyReviewButtons [data-act="retry"]')), 'no Retry for great moves');
  await enter();

  // 5. Your missed mate: Show best with Tab + Enter, then Next
  ok(await heading() === tr('app.keyReview.heading', { n: 5, total: 5 }), 'moment 5');
  await page.keyboard.press('Tab'); await sleep(100);
  ok(await page.evaluate(() => document.activeElement?.dataset.act) === 'best', 'Tab reaches "Show best"');
  await enter();
  ok(await shapeCount() > 0, 'the solution is shown with its arrow');
  await enter();
  ok(await text('#keyReviewBody') === tr('app.keyReview.endFound', { found: 1, count: 2 }), 'end: you found 1 of your 2 mistakes');
  ok(!!(await page.$('#keyReviewButtons [data-act="practice"]')), 'and offers to practice these mistakes');

  // Leave and come back
  await page.click('#keyReviewButtons [data-act="repeat"]'); await sleep(400);
  ok(await heading() === tr('app.keyReview.heading', { n: 1, total: 5 }), 'Repeat starts again');
  await page.keyboard.press('ArrowLeft'); await sleep(300);
  ok(await body() === tr('app.keyReview.left'), 'moving through the game leaves the review');
  await enter();
  ok(await heading() === tr('app.keyReview.heading', { n: 1, total: 5 }), 'Enter goes back to the same moment');

  // Filter: only my mistakes
  await page.click('#keyFilter [data-filter="mine"]'); await sleep(300);
  ok(await heading() === tr('app.keyReview.heading', { n: 1, total: 2 }), '"Only my mistakes" keeps your 2 mistakes');
  ok(await page.$eval('#keyFilter [data-filter="mine"]', e => e.getAttribute('aria-pressed')) === 'true', 'the chip says it is selected');

  // Exit, then practice these mistakes from the end
  await page.click('#btnKeyExit'); await sleep(300);
  ok(!(await visible('#keyReviewCard')) && await visible('#commentCard'), 'Exit review brings the comment back');
  await page.click('#btnKeyReview'); await sleep(300);
  await page.click('#keyFilter [data-filter="mine"]'); await sleep(300);
  for (let i = 0; i < 2; i++) { await page.click('#keyReviewButtons [data-act="next"]'); await sleep(300); }
  await page.click('#keyReviewButtons [data-act="practice"]');
  await page.waitForFunction(() => !document.querySelector('#panelPractice').classList.contains('hidden'), { timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('#practiceGame').classList.contains('hidden'), { timeout: 60000 }).catch(() => {});
  ok(await visible('#practiceGame'), '"Practice these mistakes" opens Practice filtered to this game');
  ok(pattern('app.practice.onlyGame', { title: '.+' }).test(await text('#practiceGameText')), 'and says which game');
};
