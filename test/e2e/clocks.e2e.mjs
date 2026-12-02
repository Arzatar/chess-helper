// Clocks of imported games: player clocks, time per move, low-time notes and summary rows.
import { readFile } from 'node:fs/promises';
import { Chess } from 'chess.js';

export default async ({ app, page, ok, sleep, text, visible, lang, tr, pattern, decimalSep, clickImport }) => {
  // Reference game p0 with made-up 3+2 clocks; White runs out of time at the end
  const src = new Chess();
  src.loadPgn(await readFile(new URL('../fixtures/p0.pgn', import.meta.url), 'utf8'));
  const moves = src.history();
  const clock = { w: 180, b: 180 };
  let movetext = '';
  moves.forEach((san, i) => {
    const color = i % 2 ? 'b' : 'w';
    const spent = color === 'w' ? (i < 40 ? 6 + (i % 5) * 2 : 4) : 3 + (i % 3);
    clock[color] = Math.max(0.5, clock[color] - spent + 2);
    if (color === 'w' && i >= 60) clock.w = Math.max(0.5, 14 - (i - 60) * 0.6);
    const h = Math.floor(clock[color] / 3600), m = Math.floor(clock[color] / 60) % 60, s = (clock[color] % 60).toFixed(1).padStart(4, '0');
    movetext += `${color === 'w' ? `${i / 2 + 1}. ` : `${(i + 1) / 2}... `}${san} {[%clk ${h}:${String(m).padStart(2, '0')}:${s}]} `;
  });
  const pgn = `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "WhitePlayer"]\n[Black "BlackPlayer"]\n[WhiteElo "602"]\n[BlackElo "1100"]\n[Result "1-0"]\n[TimeControl "180+2"]\n\n${movetext}1-0`;
  const dec = `\\${decimalSep(lang)}`;

  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.select('#reviewDepth', '16');
  await clickImport();
  await sleep(300);
  await page.evaluate(() => document.querySelector('#importTabs [data-src="pgn"]').click());
  await page.$eval('#pgnInput', (e, v) => { e.value = v; }, pgn);
  await page.click('#btnLoadPgn');
  await sleep(500);

  ok(await page.$eval('#moveList', e => e.classList.contains('timed')), 'the move list has a time column');
  ok((await page.$$('#moveList .times')).length === Math.ceil(moves.length / 2), 'one time cell per row');
  ok(/3:00/.test(await text('#tagTop')) && /3:00/.test(await text('#tagBottom')), 'both clocks show 3:00 at the start');

  await page.waitForFunction(() => document.querySelector('#btnReview').dataset.state === 'done', { timeout: 400000 });
  await sleep(500);
  ok(await visible('#analyzedState') && await text('#analyzedState') === tr('app.review.analyzed') && !(await page.$eval('#btnReview', b => b.offsetParent !== null)),
    'the analyze button gives way to the "Game analyzed" state');
  ok((await page.$$eval('#moveList .t.w.low, #moveList .t.w.critical', els => els.length)) > 0, 'low-time moves are marked');
  await page.keyboard.press('ArrowDown');
  await sleep(400);
  const bottom = await text('#tagBottom');
  ok(new RegExp(`0:0\\d${dec}\\d`).test(bottom), `White's clock shows tenths at the end ("${bottom}")`);
  ok(await page.$eval('#tagBottom .clock', e => e.classList.contains('critical')), "White's clock turns red");

  await page.$eval('#moveList [data-ply="63"]', e => e.click());
  await sleep(400);
  ok(await page.$('#commentCard .clock-note.low, #commentCard .clock-note.critical') !== null
    && pattern('app.clock.pressureNote', { clock: '0:1\\d' }).test(await text('#commentCard')), 'the comment warns about time pressure');
  await page.$eval('#moveList [data-ply="10"]', e => e.click());
  await sleep(300);
  ok(pattern('app.clock.note', { spent: `[\\d${dec}]+ s`, clock: '2:\\d\\d' }).test(await text('#commentCard')), 'a normal move says how long it took');
  await page.click('#btnFullSummary'); await sleep(300); // the full summary opens from the compact one
  const rows = await page.$$eval('#summaryCard tr[data-row] .name', els => els.map(e => e.textContent.trim()));
  ok(rows.join('|') === [tr('app.summary.avgTime'), tr('app.summary.lowTimeMoves'), tr('app.summary.lowTimeErrors')].join('|'), 'the summary has the time rows');

  const saved = (await app.history.list())[0];
  const full = await app.history.get(saved.id);
  ok(full.moves.filter(m => m.clock != null).length === moves.length, 'the clocks are saved with the game');
};
