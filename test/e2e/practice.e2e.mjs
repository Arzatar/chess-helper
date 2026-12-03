// Practice: exercises from your own mistakes in analyzed games (seeded from the fixtures), the
// spaced-repetition schedule, and "Convert advantages" played to the end against the bot.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyzeGame } from '../../public/js/eval.js';
import { replay, analysisResults, playedDate, playerName } from '../../public/js/game.js';
import { exercisesFrom, convertFrom, dedupe, KINDS, migrateProgress, countStatus } from '../../public/js/practice.js';
import { displaySan } from '../../public/js/notation.js';

// A Stockfish of the test's own, to choose good moves in "Convert advantages"
function stockfish() {
  const proc = spawn(fileURLToPath(new URL('../../engine/stockfish.exe', import.meta.url)));
  let out = '', waiting = null;
  proc.stdout.on('data', d => {
    out += d;
    const m = out.match(/bestmove (\S+)/);
    if (m && waiting) { const w = waiting; waiting = null; out = ''; w(m[1]); }
  });
  return {
    best: fen => new Promise(resolve => { out = ''; waiting = resolve; proc.stdin.write(`position fen ${fen}\ngo depth 12\n`); }),
    quit: () => proc.kill(),
  };
}

export default async ({ app, page, ok, sleep, seed, text, lang, tr, pattern }) => {
  const visible = sel => page.$eval(sel, e => !e.classList.contains('hidden')).catch(() => false);
  const getProgress = async () => (await (await fetch(`${app.base}/api/practice`)).json()).exercises || {};

  // ---- Empty: no games yet, so Practice says where exercises come from, with a button to import
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.click('[data-view="practice"]');
  await page.waitForFunction(() => document.querySelector('#practiceTask').innerText.trim().length > 0, { timeout: 30000 });
  ok(await text('#practiceEmptyTitle') === tr('app.practice.noneYetTitle') && pattern('app.practice.noneYet').test(await text('#practiceTask')),
    'empty: a headline and where the exercises come from');
  ok(await visible('#btnPracticeImport') && !(await visible('#btnPracticeAnalyze')), 'empty: an Import games button (nothing to analyze yet)');
  await page.click('#btnPracticeImport'); await sleep(400);
  ok(await page.$eval('#importDialog', d => d.open), 'Import games opens the import dialog');
  await page.keyboard.press('Escape'); await sleep(300);

  // Two analyzed games, one played with each color (both lost or drawn by you after being winning)
  const games = [await seed('p1', { mine: 'w', now: 1000 }), await seed('p3', { mine: 'b', now: 2000 })];
  // The same exercises the app computes, to know each one's solution
  const all = dedupe(games.flatMap(g => {
    const moves = replay(g), results = analysisResults(g);
    const ratings = { w: +g.headers.WhiteElo, b: +g.headers.BlackElo };
    const info = analyzeGame({ startFen: g.startFen, moves, ratings }, results, null).info;
    return [
      ...exercisesFrom({ gameId: g.id, startFen: g.startFen, moves, results, info, colors: [g.mine] }),
      ...convertFrom({ gameId: g.id, startFen: g.startFen, moves, results, colors: [g.mine], result: g.headers.Result, ratings }),
    ].map(x => ({ ...x, opponent: playerName(g, x.color === 'w' ? 'b' : 'w'), when: playedDate(g) }));
  }));
  const converts = all.filter(x => x.kind === 'convert');
  ok(converts.length === 2, `both games give a Convert advantages exercise (${converts.map(x => x.id)})`);
  const source = pattern('app.practice.source', { opponent: '(.+)', n: '(\\d+)' });

  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  const current = async () => {
    const id = await page.$eval('#practiceSource', e => e.dataset.exercise).catch(() => null);
    const m = (await text('#practiceSource')).match(source);
    return m && all.find(x => x.id === id);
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
  // Next once the exercise is over, Skip before
  const advance = async () => {
    if (!(await visible('#practiceButtons'))) return false; // nothing left for today
    await page.click((await visible('#btnPracticeNext')) ? '#btnPracticeNext' : '#btnPracticeSkip');
    await sleep(500);
    return true;
  };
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
  ok(pattern('app.practice.stats', { due: 0, mastered: 0 }, { anchored: true }).test(await text('#practiceStats')), 'the header: "Due today: 0 · Mastered: 0"');
  ok(pattern('app.practice.total', { count: all.length, new: all.length }, { anchored: true }).test(await text('#practiceTotal')), 'and how many there are, none tried yet');
  ok(await page.$eval('.board-controls', e => getComputedStyle(e).visibility) === 'visible'
    && await page.$eval('#btnFlip', e => getComputedStyle(e).visibility) === 'visible'
    && await page.$eval('#btnPrev', e => getComputedStyle(e).visibility) === 'hidden', 'the board controls stay, with only Flip usable');
  ok(await page.$eval('.evalbar', e => getComputedStyle(e).visibility) === 'hidden', 'the evaluation bar is hidden');

  // A kind with at least two exercises from your mistakes, for the first steps
  const group = ['material', 'mate', 'defend'].find(g => all.filter(x => KINDS[x.kind].group === g).length >= 2);
  await page.click(`[data-group="${group}"]`); await sleep(600);
  const ex = await current();
  ok(!!ex && KINDS[ex.kind].group === group, `recognizes the exercise on screen (${ex?.id}, ${ex?.kind})`);
  await sleep(800);
  ok(await shapeCount() === 0, 'no arrows or badges from the game on the exercise board');
  ok(await visible('#btnPracticeSkip') && !(await visible('#btnPracticeNext')), 'before solving: Skip, and no Next');
  ok(await page.$eval('#btnPracticeSkip', b => !b.classList.contains('primary') && !b.classList.contains('tertiary') && b.dataset.icon === 'skip-forward'), 'Skip is a secondary button with an icon (it looks like a button)');
  ok(await page.$eval('#btnPracticeOpen', b => b.tagName === 'BUTTON' && !b.classList.contains('link-button')), '"Open the game at this move" is a button');

  // Flip turns the exercise board around and back
  const orientation = () => page.$eval('.cg-wrap', e => (e.classList.contains('orientation-black') ? 'b' : 'w'));
  await page.click('#btnFlip'); await sleep(300);
  ok(await orientation() !== ex.color, 'Flip works in Practice');
  await page.click('#btnFlip'); await sleep(300);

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

  // Solve it (not at the first try: it comes back today), then the next one at the first try
  ok(await solve(ex), `solved with ${ex.bestSan}`);
  const shownBest = displaySan(ex.bestSan, { lang });
  ok(!ex.better || (await feedback()).includes(shownBest), `the explanation shows the move with this language's letters (${shownBest})`);
  ok((await feedback()).includes(tr('app.practice.comeBack')), 'after a mistake it comes back today');
  ok(await visible('#btnPracticeNext') && !(await visible('#btnPracticeSkip')), 'once solved: Next is the main button');
  await advance();
  const ex2 = await current();
  ok(ex2 && ex2.id !== ex.id, 'next shows another exercise');
  ok(await solve(ex2), 'solved at the first try');
  ok((await feedback()).includes(tr('app.practice.comesBack', { when: tr('app.practice.inDays', { count: 1 }) })), 'it says it comes back tomorrow');
  await sleep(800);
  const progress = await getProgress();
  ok(progress[ex.id]?.level === 0 && progress[ex2.id]?.level === 1, 'the progress is saved: back to the start, and level 1');
  ok(pattern('app.practice.stats', { due: 1, mastered: 0 }, { anchored: true }).test(await text('#practiceStats')), 'Due today: 1 (the failed one)');
  await advance();
  ok((await current())?.id === ex.id, 'the failed exercise comes back first');
  await page.click('#btnPracticeSolution'); await sleep(300);
  const shown = await feedback();
  ok(pattern('app.practice.solution').test(shown) || pattern('app.practice.solutionWhy').test(shown), 'show solution');
  // The one solved at the first try does not come back today
  const seenToday = [];
  for (let i = 0; i < all.length + 2; i++) { await advance(); const c = await current(); if (c) seenToday.push(c.id); }
  ok(!seenToday.includes(ex2.id), 'the exercise solved at the first try does not come back before its date');

  // Show solution plays the whole line: for a mate in 2 or more, up to the mate
  const longMate = all.find(x => x.kind === 'mate' && x.mateIn >= 2);
  if (longMate) {
    await page.click('[data-group="mate"]'); await sleep(500);
    for (let i = 0; i < all.length && (await current())?.id !== longMate.id; i++) await advance();
    if ((await current())?.id === longMate.id) {
      await page.click('#btnPracticeSolution');
      await sleep(1200 + longMate.mateIn * 2 * 900);
      ok(!!(await page.$('#practiceFeedback .solution-line')), `the whole solution is written (mate in ${longMate.mateIn})`);
      ok(!!(await page.$('cg-board square.check')), 'and played on the board up to the mate');
    } else ok(false, 'reach the mate exercise');
  }

  // ---- Convert advantages: play on from the won position against the bot, to the end
  await page.click('[data-group="convert"]'); await sleep(600);
  const conv = await current();
  ok(conv?.kind === 'convert', `a Convert advantages exercise (${conv?.id})`);
  ok(pattern('app.practice.convert.bot', { elo: String(conv.botElo) }).test(await text('#practiceTask')), `it says the bot's level (${conv.botElo})`);
  ok(await text('#btnPracticeSolution') === tr('app.practice.convert.showMove'), 'its help button is "Show a good move"');
  const sf = stockfish();
  try {
    let moves = 0;
    for (; moves < 30; moves++) {
      if (await page.$eval('#practiceFeedback', e => e.dataset.state === 'done')) break;
      const fen = await page.$eval('#practiceBox', e => e.dataset.fen);
      await play(await sf.best(fen), conv.color);
      await page.waitForFunction((before, color) => {
        const f = document.querySelector('#practiceFeedback'), box = document.querySelector('#practiceBox');
        return f.dataset.state === 'done' || (box.dataset.fen !== before && box.dataset.fen.split(' ')[1] === color && !f.innerText.includes('…'));
      }, { timeout: 30000 }, fen, conv.color).catch(() => {});
      if (moves === 0) ok(pattern('app.practice.convert.progress', { n: 1 }).test(await feedback()) || await page.$eval('#practiceFeedback', e => e.dataset.state === 'done'), 'after each move: which move it is and the advantage in words');
    }
    const end = await feedback();
    ok(pattern('app.practice.convert.passed').test(end) || pattern('app.practice.convert.mate').test(end), `played to the end and passed (${moves} moves): "${end.slice(0, 80)}…"`);
  } finally { sf.quit(); }
  ok(pattern(conv.result === '1/2-1/2' ? 'app.practice.convert.playedDraw' : 'app.practice.convert.playedLoss').test(await feedback()), 'it recalls what happened in the game');
  ok(await visible('#btnPracticeRetry') && await visible('#btnPracticeNext'), 'then: Try again and Next');
  await sleep(800);
  ok((await getProgress())[conv.id]?.level === 1, 'the result is saved in the schedule');

  // ---- None left for today: when the next ones come, and "Keep practicing"
  const other = converts.find(x => x.id !== conv.id);
  await fetch(`${app.base}/api/practice`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exercises: { ...(await getProgress()), [other.id]: { level: 1, due: (await getProgress())[conv.id].due, tries: 1, last: Date.now() } } }),
  });
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(800);
  await page.click('[data-view="practice"]');
  await page.waitForFunction(() => document.querySelector('#practiceStats').dataset.total, { timeout: 60000 });
  await page.click('[data-group="convert"]'); await sleep(600);
  ok(await text('#practiceEmptyTitle') === tr('app.practice.doneToday'), 'done for today');
  ok((await text('#practiceTask')).includes(tr('app.practice.nextReview', { count: 2, when: tr('app.practice.inDays', { count: 1 }) })), 'and the next review is tomorrow, with 2 exercises');
  ok(await visible('#btnPracticeAhead'), 'with a Keep practicing button');
  await page.click('#btnPracticeAhead'); await sleep(600);
  ok(!(await visible('#practiceEmptyTitle')), 'the headline goes away with the exercise');
  ok((await current())?.kind === 'convert', 'Keep practicing shows one anyway');
  await page.click('[data-group="all"]'); await sleep(400);

  // Start over (with undo): every exercise is new again
  ok(!(await page.$eval('#btnPracticeReset', b => b.disabled)), 'Start over is available once there is progress');
  await page.click('#btnPracticeReset'); await sleep(800);
  ok(Object.keys(await getProgress()).length === 0, 'Start over clears the progress');
  ok(!(await page.$eval('#practiceResetDone', e => e.classList.contains('hidden'))), 'and offers Undo');
  await page.click('#btnPracticeUndoReset'); await sleep(800);
  ok(Object.keys(await getProgress()).length > 0, 'Undo brings the progress back');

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
  // The game's exercises may all be done for today (the earlier steps solve some): Keep practicing
  // (Practice may still be redrawing: wait for it, then click through the page, which never misses)
  await sleep(400);
  if (await visible('#btnPracticeAhead')) { await page.$eval('#btnPracticeAhead', b => b.click()); await sleep(600); }
  const shownId = await page.$eval('#practiceSource', e => e.dataset.exercise);
  ok(all.find(x => x.id === shownId)?.gameId === target.id, 'the exercise is from that game');
  await page.click('#btnPracticeAllGames'); await sleep(800);
  ok(await page.$eval('#practiceGame', e => e.classList.contains('hidden')) && +(await page.$eval('#practiceStats', e => e.dataset.total)) === all.length, 'See all goes back to every exercise');

  // ---- Progress saved before 1.13 is carried over: solved ones at level 1, failed ones due today
  const now = Date.now();
  const old = Object.fromEntries(all.map((x, i) => [x.id, { tries: 1, streak: i === 0 ? 0 : 2, last: now }]));
  await fetch(`${app.base}/api/practice`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ exercises: old }) });
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(800);
  await page.click('[data-view="practice"]');
  await page.waitForFunction(() => document.querySelector('#practiceStats').dataset.total, { timeout: 60000 });
  const c = countStatus(all, migrateProgress(old));
  ok(c.due === 1 && c.new === 0, 'migrated: only the failed one is due today');
  ok(pattern('app.practice.stats', { due: 1, mastered: 0 }, { anchored: true }).test(await text('#practiceStats')), 'the header shows the old progress migrated');
  ok((await current())?.id === all[0].id, 'and the failed one comes first');
};
