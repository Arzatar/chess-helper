// Phase 6 of the redesign plan (docs): first run and empty states. With an empty data folder:
// "Start here" and its three buttons, the empty history and move list (each with a button that
// goes to the right place), "Start here" gone after importing, the one-time tips (gone when used or
// closed), "Import all (N)" and the import errors (chess.com answers are faked in the page),
// the category legend, and "What's new": once after a version change, never after closing it, and
// nothing for a version without notes. With E2E_SHOTS=<folder> it also saves screenshots.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startApp } from './helpers.mjs';
import { compareVersions } from '../../public/js/onboarding.js';
import { lookup } from '../../public/js/i18n.js';

export default async ({ app, page, ok, sleep, errors, seed, text, visible, lang, tr, clickImport }) => {
  const shots = process.env.E2E_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/${lang}-${name}.png` }); };
  const readSettings = async (dir = app.dataDir) => JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'));
  const reload = async () => { await page.reload({ waitUntil: 'networkidle0' }); await sleep(800); };
  const shown = sel => page.$eval(sel, e => e.offsetParent !== null).catch(() => false);
  const dialogOpen = () => page.$eval('#importDialog', d => d.open);

  // ---------------------------------------------------------------- First run: "Start here"
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(1000);
  ok(await visible('#startHere') && await text('#startHereTitle') === tr('app.start.title'), 'a first run shows "Start here"');
  ok(await text('#btnStartImport') === tr('app.start.import') && await text('#btnStartBot') === tr('app.start.bot') && await text('#btnStartSetup') === tr('app.start.setup'),
    'with Import my games, Play a bot and Set up a position');
  ok(await page.$$eval('#panelGame button.primary', bs => bs.filter(b => b.offsetParent !== null).length) === 1, 'one main button in the panel');
  ok(!(await shown('#analysisCard')) && !(await shown('#moveList')), 'nothing to analyze or list yet: those cards wait');
  ok(await visible('#freeInfo') && await text('#freeInfo') === tr('app.players.freeAnalysis'), 'the empty board is called "Free analysis"');
  ok(!(await shown('#btnUndo')), 'Undo is not shown without moves');
  ok(!(await visible('#whatsNew')), 'a fresh install gets no "What\'s new"');
  ok(!(await visible('#tipLine')), 'and no tip on an empty board');
  ok(!(await page.$eval('#arrowsToggle', e => e.checked)), 'the engine draws no arrows until asked');
  await shot('start-here');

  await page.click('#btnStartImport'); await sleep(300);
  ok(await dialogOpen(), 'Import my games opens the import dialog');
  await page.keyboard.press('Escape'); await sleep(300);

  await page.click('#btnStartBot'); await sleep(500);
  ok(await page.$eval('[data-view="new"]', b => b.classList.contains('active')) && await page.evaluate(() => document.activeElement?.id) === 'btnStart',
    'Play a bot opens the Play tab on "Start game"');
  ok((await page.$eval('#newSideB', s => s.value)).startsWith('bot:'), 'with a bot against you');
  await page.click('[data-view="game"]'); await sleep(300);
  await page.click('#btnStartSetup'); await sleep(500);
  ok(await page.$eval('[data-view="new"]', b => b.classList.contains('active')) && await page.evaluate(() => !!document.activeElement?.closest('#paletteW')),
    'Set up a position opens the Play tab on the pieces');
  await page.click('[data-view="game"]'); await sleep(300);
  ok(await visible('#startHere'), '"Start here" is still there while there is no game');

  // ---------------------------------------------------------------- Empty Practice (same shape as the others)
  await page.click('[data-view="practice"]');
  await page.waitForFunction(() => document.querySelector('#practiceTask').innerText.trim().length > 0, { timeout: 30000 });
  ok(await text('#practiceEmptyTitle') === tr('app.practice.noneYetTitle') && await text('#practiceTask') === tr('app.practice.noneYet') && await visible('#btnPracticeImport'),
    'empty Practice: a headline, a sentence and Import games');
  await shot('practice-empty');
  await page.click('[data-view="game"]'); await sleep(300);

  // ---------------------------------------------------------------- Empty history
  await page.click('#btnHistory'); await sleep(500);
  ok(await text('#historyList .empty-state h3') === tr('app.history.emptyTitle') && await text('#historyList .empty-state p') === tr('app.history.empty'),
    'the empty history has a headline and a sentence');
  ok(!(await visible('#historySearch')), 'and no search box (there is nothing to search)');
  await shot('history-empty');
  await page.click('#historyList .empty-state button'); await sleep(500);
  ok(await dialogOpen() && !(await page.$('#historyPanel.open')), 'and its button closes the history and opens the import dialog');

  // ---------------------------------------------------------------- Import: errors with a fix, "Import all (N)"
  // The answers of chess.com are faked in the page (no network in the tests)
  const pgn = await readFile(new URL('../fixtures/p6.pgn', import.meta.url), 'utf8');
  const found = [1, 2].map(n => ({
    source: 'chess.com', url: `https://www.chess.com/game/live/${n}`, pgn: pgn.replace('[White "Blancas"]', '[White "Tester"]'), speed: 'blitz',
    date: Date.UTC(2026, 10, n), white: { name: 'Tester', rating: 650, result: 'win' }, black: { name: 'Negras', rating: 475, result: 'resigned' },
  }));
  await page.setRequestInterception(true);
  const onRequest = r => {
    const m = r.url().match(/\/api\/chesscom\/([^/?]+)/);
    if (!m) return r.continue();
    const user = decodeURIComponent(m[1]);
    if (user === 'nobody') return r.respond({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'user-not-found', site: 'chess.com' }) });
    if (user === 'quiet') return r.respond({ status: 200, contentType: 'application/json', body: '[]' });
    return r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(user === 'Tester' ? found : []) });
  };
  page.on('request', onRequest);
  const search = async user => {
    await page.$eval('#userInput', (e, v) => { e.value = v; }, user);
    await page.click('#userForm button[type="submit"]'); await sleep(600);
  };
  await search('nobody');
  // The browser logs the faked 404 (the same answer the server gives for an unknown user)
  errors.splice(0, errors.length, ...errors.filter(e => !/status of 404/.test(e)));
  ok(await text('#gameList .notice.error') === tr('server.user-not-found', { user: 'nobody', site: 'chess.com' }), 'a user that does not exist: the error names it and says how to fix it');
  await search('quiet');
  ok(await text('#gameList .notice') === tr('app.import.noneFound', { user: 'quiet', site: 'chess.com' }), 'no games: says so and suggests the other ways');
  await search('@Tester');
  ok(await page.$eval('#userInput', e => e.value) === 'Tester', 'a leading @ is taken off');
  ok(await text('.found-row span') === tr('app.import.found', { count: 2 }) && await text('#btnImportFound') === tr('app.import.importFound', { count: 2 }),
    'the results say how many there are, with "Import all (2)"');
  await shot('import-found');
  await page.click('#btnImportFound'); await sleep(2500);
  page.off('request', onRequest);
  await page.setRequestInterception(false);
  ok(!(await dialogOpen()) && await page.$$eval('#historyList .history-item', l => l.length) === 2, 'Import all saves both games in the history');
  ok(await visible('#btnAnalyzeMissing'), 'which offers to analyze them');
  await page.click('#historyClose'); await sleep(300);
  ok(!(await visible('#startHere')), '"Start here" goes away as soon as there is a game');
  await reload();
  ok(!(await visible('#startHere')) && await shown('#analysisCard'), 'and does not come back');

  // ---------------------------------------------------------------- Empty move list (with games in the history)
  ok(await text('#moveList .empty-state h3') === tr('app.moves.emptyTitle') && await text('#moveList .empty-state p') === tr('app.moves.empty'),
    'the empty move list has a headline and a sentence');
  await page.click('#moveList .empty-state button'); await sleep(500);
  ok(!!(await page.$('#historyPanel.open')), 'and its button opens the history');

  // ---------------------------------------------------------------- One-time tips
  await page.$eval('.h-open', e => e.click()); await sleep(1000);
  ok(await visible('#tipLine') && await text('#tipText') === tr('app.tips.wheel'), 'a game with moves: the tip about the wheel');
  await shot('tip');
  const box = await page.$eval('.board-wrap', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(box.x, box.y);
  await page.mouse.wheel({ deltaY: 100 }); await sleep(500);
  ok(!(await visible('#tipLine')), 'using the wheel ends the tip');
  ok((await readSettings()).tipWheelSeen === true, 'and that is remembered');
  ok(!(await visible('#tipLine')), 'no second tip in the same session');
  await reload();
  await page.click('#btnHistory'); await sleep(400);
  await page.$eval('.h-open', e => e.click()); await sleep(1000);
  ok(await page.$eval('#tipLine', e => e.dataset.tip) === 'draw' && await text('#tipText') === tr('app.tips.draw'), 'the next session: the tip about drawing (the chart tip waits for an analyzed game)');
  await page.click('#tipClose'); await sleep(400);
  ok(!(await visible('#tipLine')) && (await readSettings()).tipDrawSeen === true, '"Got it" closes it for good');

  // ---------------------------------------------------------------- Category legend
  await seed('p6', { mine: 'w' });
  await reload();
  await page.click('#btnHistory'); await sleep(400);
  await page.$$eval('.h-open', els => els.find(e => e.closest('.history-item').querySelector('.h-acc')).click()); await sleep(1200);
  ok(await page.$eval('#tipLine', e => e.dataset.tip) === 'chart', 'with an analyzed game, the tip about the chart');
  await page.click('#graph'); await sleep(400);
  ok(!(await visible('#tipLine')) && (await readSettings()).tipChartSeen === true, 'clicking the chart ends it');
  await page.click('#btnFullSummary'); await sleep(300);
  ok(await text('#clsLegend summary') === tr('app.summary.legend'), 'the full summary has "What does each category mean?"');
  await page.click('#clsLegend summary'); await sleep(300);
  const legend = await page.$$eval('#clsLegend dl > div', ds => ds.map(d => [d.dataset.cls, d.querySelector('dd').textContent]));
  ok(legend.length === 10 && legend.every(([cls, meaning]) => meaning === tr(`chess.class.${cls}.meaning`)), 'with the ten categories and their meaning');
  await page.click('#btnFirst'); await page.click('#btnNext'); await sleep(400); // the summary is drawn again
  ok(await page.$eval('#clsLegend', d => d.open), 'it stays open while you move through the game');
  const title = await page.$eval('#summaryCard .summary-table .badge', b => b.title);
  ok(title === `${tr('chess.class.brilliant.label')}: ${tr('chess.class.brilliant.meaning')}`, `each category icon says its meaning too ("${title}")`);
  await shot('legend');

  // ---------------------------------------------------------------- "What's new" after an update
  const notes = lookup('news.notes', lang);
  const version = Object.keys(notes).sort(compareVersions).at(-1);
  const updated = await startApp({ settings: { language: lang, boardTipSeen: true, seenVersion: '1.0.0' }, version });
  try {
    await page.goto(updated.base, { waitUntil: 'networkidle0' }); await sleep(1000);
    ok(await visible('#whatsNew') && await text('#whatsNewTitle') === tr('news.title', { version }), `after updating to ${version}, "What's new" appears`);
    const items = await page.$$eval('#whatsNewList li', l => l.map(e => e.textContent));
    ok(items.length === notes[version].length && items.every((s, i) => s === notes[version][i]), 'with that version\'s notes');
    ok((await readSettings(updated.dataDir)).seenVersion === version, 'and it is written down as seen at once');
    await shot('whats-new');
    await page.click('#whatsNewClose'); await sleep(300);
    ok(!(await visible('#whatsNew')), 'it can be closed');
    await reload();
    ok(!(await visible('#whatsNew')), 'and it does not come back');
  } finally {
    await updated.stop();
  }
  // A version without notes (a small fix): nothing to tell, and it is written down anyway
  const fix = await startApp({ settings: { language: lang, boardTipSeen: true, seenVersion: version }, version: `${version.split('.').slice(0, 2).join('.')}.99` });
  try {
    await page.goto(fix.base, { waitUntil: 'networkidle0' }); await sleep(1000);
    ok(!(await visible('#whatsNew')), 'a version without notes shows nothing');
    ok((await readSettings(fix.dataDir)).seenVersion.endsWith('.99'), 'and is written down as seen');
  } finally {
    await fix.stop();
  }
};
