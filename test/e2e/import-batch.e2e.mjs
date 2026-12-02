// Importing a PGN file with several games and analyzing them all (batch), with stop and resume.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';

const pgn = (white, black, date, moves, result) => `[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "${date}"]\n[Round "-"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n[WhiteElo "400"]\n[BlackElo "450"]\n[TimeControl "600"]\n[EndTime "3:48:22 GMT+0000"]\n\n${moves} ${result}`;

export default async ({ app, page, ok, sleep, text, visible, tr, pattern, clickImport }) => {
  const small = join(app.dataDir, 'small.pgn');
  await writeFile(small, [
    pgn('Me', 'Rival1', '2024.03.08', '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#', '1-0'),
    pgn('Rival2', 'Me', '2025.06.01', '1. f3 e5 2. g4 Qh4#', '0-1'),
    pgn('Me', 'Rival3', '2024.11.20', '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6', '*'),
  ].join('\n\n'));
  const long = join(app.dataDir, 'long.pgn');
  const fx = async id => (await readFile(new URL(`../fixtures/${id}.pgn`, import.meta.url), 'utf8')).trim();
  await writeFile(long, [await fx('p0'), await fx('p1')].join('\n\n'));
  const history = () => app.history.list();

  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.select('#reviewDepth', '16');
  const closeHistory = async () => { if (await page.$('#historyPanel.open')) { await page.click('#historyClose'); await sleep(300); } };
  async function openFile(path) {
    await clickImport();
    await sleep(300);
    await page.evaluate(() => document.querySelector('#importTabs [data-src="pgn"]').click());
    await sleep(200);
    await (await page.$('#pgnFile')).uploadFile(path);
    await sleep(500);
  }

  // A file with 3 games: it says so, imports them all and analyzes them
  await openFile(small);
  ok(await text('#pgnCount') === tr('app.import.count', { count: 3 }), 'says how many games the file has');
  ok(await text('#btnLoadPgn') === tr('app.import.importAll', { count: 3 }), 'buttons say all of them are imported');
  ok(await text('#pgnFileName') === 'small.pgn', 'shows the file name');
  await page.click('#btnLoadPgn');
  let sawBar = false;
  for (let i = 0; i < 40 && !sawBar; i++) { sawBar = await visible('#batchBar'); await sleep(50); }
  await sleep(1000);
  let h = await history();
  ok(h.length === 3, `3 games saved (${h.length})`);
  ok(h.map(e => e.played).join(',') === '2025-06-01,2024-11-20,2024-03-08', 'sorted by the date they were played');
  ok(h.every(e => e.mine), "the owner's side is known in all of them");
  ok(h.every(e => e.title == null), 'no custom title is stored (it is built from the players when shown)');
  ok(sawBar, 'the progress bar appears');
  await page.waitForFunction(() => document.querySelector('#batchBar').classList.contains('hidden'), { timeout: 300000 });
  h = await history();
  ok(h.every(e => e.accuracy), 'the 3 games end up analyzed');
  ok(await text('#toast') === tr('app.batch.finished', { count: 3 }), 'says the analysis finished');

  // The history shows the titles built from the players, in this language
  const titles = await page.$$eval('#historyList .h-open', els => els.map(e => e.textContent.trim()));
  ok(titles.includes(tr('chess.game.versus', { white: 'Rival2', black: 'Me' })), `history titles ("${titles[0]}")`);

  // Importing the same file again doesn't duplicate anything
  await closeHistory();
  await openFile(small);
  await page.click('#btnLoadPgnOnly');
  await sleep(1200);
  ok((await history()).length === 3, 'the same file again adds nothing');
  ok((await text('#toast')).includes(tr('app.import.repeated', { count: 3 })), 'and says so');

  // A game played with Black opens from Black's side
  await closeHistory();
  await page.click('#btnHistory'); await sleep(800);
  const black = h.find(e => e.mine === 'b');
  await page.$eval(`.history-item[data-id="${black.id}"] .h-open`, e => e.click());
  await sleep(800);
  ok(await page.$eval('.cg-wrap', e => e.classList.contains('orientation-black')), 'a game played with Black is shown from Black');

  // Long games: stop halfway and resume with "Analyze the rest"
  await closeHistory();
  await page.select('#reviewDepth', '22');
  await openFile(long);
  await page.click('#btnLoadPgn');
  await sleep(1200);
  ok(await visible('#batchBar'), 'batch analysis of the long games starts');
  await closeHistory();
  ok(await text('#pvLines') === tr('app.engine.batchBusy'), 'live engine paused meanwhile');
  await page.click('#btnBatchStop');
  await sleep(1000);
  ok(!(await visible('#batchBar')), 'Stop hides the bar');
  const stopped = +((await text('#toast')).match(pattern('app.batch.stopped', { done: '(\\d)', total: 2 }))?.[1] ?? 9);
  ok(stopped < 2, 'it says it stopped');
  await page.click('#btnHistory'); await sleep(800);
  ok(await visible('#btnAnalyzeMissing') && await text('#btnAnalyzeMissing') === tr('app.history.analyzeMissing', { count: 2 - stopped }), '"Analyze the rest" offers the rest');
  await page.click('#btnAnalyzeMissing');
  await sleep(300);
  ok(await visible('#batchBar') && !(await visible('#btnAnalyzeMissing')), 'resumes and hides the button');
  await page.waitForFunction(() => document.querySelector('#batchBar').classList.contains('hidden'), { timeout: 900000 });
  h = await history();
  ok(h.length === 5 && h.every(e => e.accuracy), 'all 5 games end up analyzed');
};
