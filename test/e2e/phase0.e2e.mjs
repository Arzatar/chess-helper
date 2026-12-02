// Phase 0 of the redesign plan (docs): contrast, graph, keyboard, errors, imported players, numbers.
export default async ({ app, page, ok, sleep, seed, text, visible, lang, tr, pattern, decimalSep, clickImport }) => {
  const game = await seed('p6', { mine: 'w' });
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  ok(await page.evaluate(() => document.documentElement.lang) === lang, `the page is in ${lang}`);

  // Nothing inside the closed history panel can take the keyboard focus
  let inside = 0;
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.getElementById('historyPanel').contains(document.activeElement))) inside++;
  }
  ok(inside === 0, `Tab never enters the closed history (${inside} of 30)`);

  // H opens the history without typing an "h"; a saved game opens with the keyboard only
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('h');
  await sleep(400);
  ok(await page.$eval('#historyPanel', e => e.classList.contains('open')), 'H opens the history');
  ok(await page.$eval('#historySearch', e => e.value) === '', 'and does not type "h" into the search box');
  ok(await page.$eval('#historySearch', e => e.placeholder) === tr('app.history.search'), 'the search box has its hint');
  await page.keyboard.press('Escape');
  await sleep(300);
  ok(!(await page.$eval('#historyPanel', e => e.classList.contains('open'))), 'Esc closes it even with the focus in the search box');
  ok(await page.evaluate(() => document.activeElement?.id) === 'btnHistory', 'and the focus goes back to the History button');
  await page.keyboard.press('Enter'); // reopens it (the button has the focus)
  await sleep(400);
  let opened = false;
  for (let i = 0; i < 6 && !opened; i++) {
    await page.keyboard.press('Tab');
    opened = await page.evaluate(() => document.activeElement?.classList.contains('h-open'));
  }
  ok(opened, 'Tab reaches a saved game in the history');
  await page.keyboard.press('Enter');
  await sleep(1000);
  ok(await page.$eval('#moveList', e => e.querySelectorAll('[data-ply]').length) === game.moves.length, 'Enter opens it');

  // Imported game: the real players instead of side selectors
  const info = await text('#importedInfo');
  ok(await visible('#importedInfo') && pattern('app.players.imported', { white: '.+', black: '.+' }).test(info), `imported players shown ("${info}")`);
  ok(!(await page.$eval('#sideW', e => e.offsetParent !== null)), 'no side selectors for an imported game');

  // The evaluation graph is visible at the usual window sizes
  for (const [w, h] of [[1600, 1000], [1280, 800]]) {
    await page.setViewport({ width: w, height: h });
    await sleep(400);
    const gh = await page.$eval('#graph', e => e.getBoundingClientRect().height);
    ok(gh >= 90, `graph is visible at ${w}×${h} (${Math.round(gh)} px)`);
  }
  await page.setViewport({ width: 1600, height: 1000 });

  // Numbers follow the language: accuracy in the summary
  const acc = await page.$eval('.acc-box.white', e => e.textContent.trim());
  ok(new RegExp(`^\\d+\\${decimalSep(lang)}\\d$`).test(acc), `accuracy uses the language's decimal separator ("${acc}")`);

  // Contrast: dark text on the green primary button (with the game analyzed it is "Review key moments")
  const color = await page.$eval('#btnKeyReview', e => getComputedStyle(e).color);
  ok(color === 'rgb(16, 20, 12)', `primary button text is dark (${color})`);

  // Every button that is only an icon has a name for screen readers
  const unnamed = await page.$$eval('button', bs => bs
    .filter(b => b.offsetParent !== null && !/\p{L}{3}/u.test(b.textContent) && !b.getAttribute('aria-label'))
    .map(b => b.id || b.className || b.textContent.trim()));
  ok(!unnamed.length, `icon-only buttons have aria-label${unnamed.length ? ` (missing: ${unnamed.join(', ')})` : ''}`);
  ok(!!(await page.$('[aria-live]')), 'there is an aria-live region for messages');

  // An invalid PGN keeps the dialog open and shows the error under the text box
  await clickImport();
  await sleep(300);
  await page.evaluate(() => document.querySelector('#importTabs [data-src="pgn"]').click());
  await page.$eval('#pgnInput', e => { e.value = 'this is not a game'; e.dispatchEvent(new Event('input')); });
  await page.click('#btnLoadPgn');
  await sleep(500);
  ok(await page.$eval('#importDialog', d => d.open), 'invalid PGN: the dialog stays open');
  ok(await visible('#pgnError') && await text('#pgnError') === tr('app.import.invalid'), `and the error is shown under the box ("${(await text('#pgnError')).slice(0, 50)}…")`);
  ok(!(await visible('#toast')), 'and no toast is used for it');
  await page.keyboard.press('Escape');

  // Board editor: the piece counter is hidden for a normal position
  await page.click('[data-view="new"]');
  await sleep(400);
  ok(await page.$eval('#pieceBudget', e => e.textContent.trim()) === '', 'editor counter hidden for the starting position');
  ok(await text('#editProblems') === tr('app.editor.playable'), 'the starting position can be played');
};
