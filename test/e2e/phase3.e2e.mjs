// Phase 3 of the redesign plan (docs): Settings page (live and remembered), themes (including
// "Follow Windows", emulated), the three board colors with Blue by default and the one-time tip,
// the half-screen layout, Undo instead of confirm (delete a game, resign), the analysis with
// Cancel, the editor and a keyboard-only journey. With E2E_SHOTS=<folder> it also saves screenshots
// (dark and light, the three boards, the Settings page, 960 px) to look at by eye.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openSettings } from './helpers.mjs';

const BOARD = { blue: 'rgb(222, 227, 230)', brown: 'rgb(240, 217, 181)', green: 'rgb(238, 238, 210)' };
const BG = { dark: 'rgb(22, 21, 18)', light: 'rgb(243, 241, 238)' };

export default async ({ app, page, ok, sleep, seed, text, visible, lang, tr, pattern, clickImport }) => {
  const shots = process.env.E2E_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/${lang}-${name}.png` }); };
  const ctrl = async key => { await page.keyboard.down('Control'); await page.keyboard.press(key); await page.keyboard.up('Control'); await sleep(300); };
  const boardColor = () => page.$eval('cg-board', e => getComputedStyle(e).backgroundColor);
  const bodyColor = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const settingsFile = join(app.dataDir, 'settings.json');
  const readSettings = async () => JSON.parse(await readFile(settingsFile, 'utf8'));
  const toastShown = async () => visible('#toast');
  const reload = async () => { await page.reload({ waitUntil: 'networkidle0' }); await sleep(700); };
  // Switches and board previews hide their input: a person clicks the label
  const pick = sel => page.$eval(sel, e => e.closest('label').click()).then(() => sleep(300));

  // ---------------------------------------------------------------- Blue board by default, and the tip
  // A fresh install: Blue, and no tip (that board was never brown for them)
  await rm(settingsFile, { force: true });
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  ok(await boardColor() === BOARD.blue, `a fresh install has the blue board (${await boardColor()})`);
  ok(!(await toastShown()), 'and no tip about the board');
  // Someone who used an older version (settings without the new options): the tip, once
  await writeFile(settingsFile, JSON.stringify({ language: lang }));
  await reload();
  ok(await toastShown() && await text('#toastText') === tr('app.tips.blueBoard'), `the one-time tip after the update ("${await text('#toastText')}")`);
  ok(await text('#toastAction') === tr('app.tips.boardSettings'), 'with a button to the board settings');
  await page.click('#toastAction'); await sleep(400);
  ok(await page.$eval('#settingsDialog', d => d.open) && await visible('#settingsContent [data-cat="board"]'), 'which opens Settings › Board');
  await page.keyboard.press('Escape'); await sleep(200);
  await reload();
  ok(!(await toastShown()), 'the tip is not shown again');
  ok((await readSettings()).boardTipSeen === true, 'and that is remembered');

  // ---------------------------------------------------------------- The 960 px layout: comment next to the board
  const p6 = await seed('p6', { mine: 'w' });
  await reload();
  await page.setViewport({ width: 960, height: 1000 }); await sleep(300);
  await page.click('#btnHistory'); await sleep(500);
  await page.$eval('.h-open', e => e.click()); await sleep(1000);
  await page.$eval('[data-ply="24"]', e => e.click()); await sleep(800);
  const lay = await page.evaluate(() => {
    const box = sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const board = box('#board');
    const comment = box('#commentCard');
    return { board, comment, h: innerHeight, scroll: document.querySelector('#panelGame').scrollTop };
  });
  ok(lay.comment.left >= lay.board.right && lay.comment.height > 0, `960×1000: two columns, the comment is next to the board (board ${Math.round(lay.board.width)} px)`);
  ok(lay.comment.bottom <= lay.h && lay.scroll === 0, `and it is fully visible without scrolling (bottom ${Math.round(lay.comment.bottom)} of ${lay.h})`);
  ok(lay.board.width >= 520, `the board keeps a good size at half screen (${Math.round(lay.board.width)} px)`);
  await shot('960x1000-game');
  await page.setViewport({ width: 1600, height: 1000 }); await sleep(400);

  // ---------------------------------------------------------------- Board colors: instant and remembered
  await openSettings(page, 'board');
  await shot('settings-board');
  ok(await page.$eval('#settingsDialog input[name="board"][value="blue"]', r => r.checked), 'Blue is selected');
  ok(!(await page.$eval('[data-reset="board"]', b => b.disabled === false)), 'no Reset while it is the default');
  for (const board of ['brown', 'green']) {
    await pick(`#settingsDialog input[name="board"][value="${board}"]`);
    ok(await boardColor() === BOARD[board], `${board} board applies at once (${await boardColor()})`);
  }
  await page.keyboard.press('Escape'); await sleep(200);
  await shot('1600-board-green');
  await reload();
  ok(await boardColor() === BOARD.green && (await readSettings()).board === 'green', 'the board color is remembered');
  await openSettings(page, 'board');
  await page.click('[data-reset="board"]'); await sleep(300);
  ok(await boardColor() === BOARD.blue && !('board' in await readSettings()), 'Reset brings the blue board back');
  await pick('#settingsDialog input[name="board"][value="brown"]');
  await page.keyboard.press('Escape'); await sleep(200);
  await shot('1600-board-brown');
  await openSettings(page, 'board');
  await page.click('[data-reset="board"]'); await sleep(300);
  await page.keyboard.press('Escape'); await sleep(200);
  await shot('1600-board-blue');

  // ---------------------------------------------------------------- Themes: Dark, Light, Follow Windows (emulated)
  // Contrast of the main text on the cards and the window, measured on screen
  const contrastOnScreen = () => page.evaluate(() => {
    const rgb = s => s.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
    const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const card = getComputedStyle(document.querySelector('.card'));
    const muted = getComputedStyle(document.querySelector('.comment .detail, .hint'));
    return Math.min(ratio(card.color, card.backgroundColor), ratio(muted.color, card.backgroundColor), ratio(getComputedStyle(document.body).color, getComputedStyle(document.body).backgroundColor));
  });
  ok(await bodyColor() === BG.dark && !(await page.evaluate(() => document.documentElement.dataset.theme)), 'Dark is the default theme');
  await openSettings(page, 'general');
  await page.click('#settingsDialog input[name="theme"][value="light"]'); await sleep(300);
  ok(await bodyColor() === BG.light, `Light applies at once (${await bodyColor()})`);
  await shot('settings-light');
  await page.keyboard.press('Escape'); await sleep(200);
  ok(await contrastOnScreen() >= 4.5, `light theme: text contrast on screen ${(await contrastOnScreen()).toFixed(2)}:1`);
  await shot('1600-light');
  await reload();
  ok(await bodyColor() === BG.light, 'the theme is remembered');
  await openSettings(page, 'general');
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await page.click('#settingsDialog input[name="theme"][value="system"]'); await sleep(300);
  ok(await bodyColor() === BG.dark, 'Follow Windows with Windows in dark: dark');
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]); await sleep(300);
  ok(await bodyColor() === BG.light, 'Windows switches to light: the app follows at once');
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]); await sleep(300);
  ok(await bodyColor() === BG.dark, 'and back to dark');
  await page.click('[data-reset="theme"]'); await sleep(300);
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]); await sleep(300);
  ok(await bodyColor() === BG.dark, 'Reset: Dark again, whatever Windows uses');
  await page.emulateMediaFeatures([]);
  await page.keyboard.press('Escape'); await sleep(200);
  ok(await contrastOnScreen() >= 4.5, `dark theme: text contrast on screen ${(await contrastOnScreen()).toFixed(2)}:1`);
  await shot('1600-dark');

  // ---------------------------------------------------------------- Other options: live, remembered, Reset
  await openSettings(page, 'analysis');
  await shot('settings-analysis');
  await pick('#settingsDialog input[name="engineArrows"]');
  ok(await page.$eval('#arrowsToggle', c => c.checked), 'Engine arrows in Settings turns on the switch in the engine card');
  await page.click('#settingsDialog input[name="multipv"][value="1"]'); await sleep(2500);
  await openSettings(page, 'board');
  await pick('#settingsDialog input[name="squareCoords"]');
  ok(await page.$$eval('cg-container coords.squares', e => e.length) === 8, 'Coordinates on every square draws them at once');
  await openSettings(page, 'accessibility');
  await pick('#settingsDialog input[name="singleKeys"]');
  await page.keyboard.press('Escape'); await sleep(200);
  ok(await page.$$eval('#pvLines .pv-line', e => e.length) <= 1, 'one engine line after choosing 1');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('h'); await sleep(300);
  ok(!(await page.$eval('#historyPanel', e => e.classList.contains('open'))), 'with single-key shortcuts off, H does nothing');
  await reload();
  const s = await readSettings();
  ok(s.engineArrows === true && s.multipv === 1 && s.squareCoords === true && s.singleKeys === false, `all of it is saved (${JSON.stringify(s)})`);
  ok(await page.$$eval('cg-container coords.squares', e => e.length) === 8 && await page.$eval('#arrowsToggle', c => c.checked), 'and in use after a restart');
  // Search finds an option in any category, without accents
  await openSettings(page, 'general');
  await page.type('#settingsSearch', tr('app.settings.singleKeys').slice(0, 6).normalize('NFD').replace(/[̀-ͯ]/g, ''));
  await sleep(300);
  ok(await page.$eval('[data-setting="singleKeys"]', e => e.offsetParent !== null), 'the search box finds an option of another category');
  await page.$eval('#settingsSearch', e => { e.value = ''; e.dispatchEvent(new Event('input')); });
  await page.click('#settingsNav [data-cat="about"]'); await sleep(200);
  await page.click('#btnResetAll'); await sleep(400);
  ok(await toastShown() && await text('#toastAction') === tr('common.undo'), 'Reset all offers Undo');
  const reset = await readSettings();
  ok(!('engineArrows' in reset) && !('multipv' in reset) && !('singleKeys' in reset) && reset.language === lang, `Reset all keeps only the language (${JSON.stringify(reset)})`);
  ok(await page.$$eval('cg-container coords.squares', e => e.length) === 0, 'and the board is back to normal at once');
  await page.keyboard.press('Escape'); await sleep(200);

  // ---------------------------------------------------------------- Engine status in words
  const status = await page.$eval('#engineStatus', e => ({ state: e.dataset.state, text: e.innerText.trim(), title: e.title }));
  ok(['ready', 'analyzing'].includes(status.state) && status.text === tr(`app.status.${status.state}`), `engine status in one word ("${status.text}")`);
  ok(status.title.length > status.text.length, 'with the details in its tooltip');
  ok(!(await page.$('#maxCpu')), 'the processor limit left the title bar');

  // ---------------------------------------------------------------- Delete → Undo (trash), with the button and with Ctrl+Z
  await page.click('#btnHistory'); await sleep(500);
  const before = await page.$$eval('.history-item', e => e.length);
  await page.click('.history-item [data-act="delete"]'); await sleep(600);
  ok(await page.$$eval('.history-item', e => e.length) === before - 1, 'delete acts at once, without asking');
  ok(await toastShown() && pattern('app.history.deleted').test(await text('#toastText')), `and says so ("${await text('#toastText')}")`);
  ok((await readdir(join(app.dataDir, 'trash'))).length === 1, 'the game is kept in the trash folder');
  await page.click('#toastAction'); await sleep(800);
  ok(await page.$$eval('.history-item', e => e.length) === before, 'Undo brings it back');
  await page.click('.history-item [data-act="delete"]'); await sleep(600);
  await page.evaluate(() => document.activeElement?.blur());
  await ctrl('z'); await sleep(600);
  ok(await page.$$eval('.history-item', e => e.length) === before, 'Ctrl+Z undoes the deletion too');
  await page.keyboard.press('Escape'); await sleep(300);

  // ---------------------------------------------------------------- A game against a bot: collapsed cards, level in words, resign → Undo
  await page.click('[data-view="new"]'); await sleep(500);
  ok(await visible('#btnEditStart') && await page.$eval('#btnEditStart', b => b.closest('.board-controls') !== null), 'editor actions are below the board');
  ok(!(await page.$eval('#btnFirst', b => b.offsetParent !== null)), 'instead of the move navigation');
  const queen = await page.$eval('#paletteW [data-role="queen"]', b => ({ label: b.getAttribute('aria-label'), tag: b.tagName }));
  ok(queen.tag === 'BUTTON' && queen.label === tr('app.editor.place', { piece: tr('app.editor.pieces.white.queen') }), `the palette is made of buttons ("${queen.label}")`);
  await page.focus('#paletteW [data-role="queen"]');
  await page.keyboard.press('Enter'); await sleep(200);
  ok(await page.$eval('#paletteW [data-role="queen"]', b => b.getAttribute('aria-pressed')) === 'true', 'Enter chooses a piece');
  ok(await page.$eval('#btnHand', b => b.getAttribute('aria-pressed')) === 'false', 'and the Move tool is no longer active');
  await page.keyboard.press('Escape'); await sleep(200);
  // Too many pieces: one sentence with the fix, the detail behind "Why?"
  await page.$eval('#panelNew details.more', d => { d.open = true; });
  await page.$eval('#editFen', e => { e.value = 'QQQQQQQQ/QQQQQQQQ/8/8/8/8/8/K6k w - - 0 1'; });
  await page.click('#btnFenApply'); await sleep(300);
  ok(pattern('app.editor.removePieces.w', { count: 7 }).test(await text('#editProblems')), `the problem in one sentence ("${await text('#editProblems')}")`);
  ok(await visible('#editProblemsWhy'), 'with "Why?" for the detail');
  await page.click('#btnEditStart'); await sleep(300);
  ok(!(await visible('#editProblemsWhy')) && await text('#editProblems') === tr('app.editor.playable'), 'the starting position can be played');
  await shot('1600-play');
  await page.click('#btnStart'); await sleep(1200);
  ok(await visible('#engineCollapsed') && await text('#engineCollapsed') === `${tr('app.engine.offWhilePlaying')} ${tr('app.engine.turnOn')}`.trim(), 'playing a bot, the engine card is one line with "Turn on"');
  ok(await visible('#btnImport') && !(await page.$eval('#btnReview', b => b.offsetParent !== null)) && !(await page.$eval('#reviewDepth', b => b.offsetParent !== null)), 'and the analysis card keeps only Import');
  ok((await text('#tagTop')).includes(tr('app.level.intermediate')), `the bot's level in words ("${await text('#tagTop')}")`);
  // The hint in steps with text (Phase 4): what to look for, which piece, the move
  await page.click('#btnHint');
  await page.waitForFunction(t => { const e = document.querySelector('#botHintText'); return !e.classList.contains('hidden') && e.textContent !== t; }, { timeout: 20000 }, tr('app.botHint.thinking')).catch(() => {});
  ok(await visible('#botHintText') && (await text('#botHintText')).length > 10, `hint, step 1: what to look for ("${await text('#botHintText')}")`);
  ok(await text('#btnHint') === tr('app.botHint.more'), 'the button then asks "Which piece?"');
  await page.click('#btnHint'); await sleep(300);
  ok(pattern('app.botHint.piece', { square: '[a-h][1-8]' }, { anchored: true }).test(await text('#botHintText')), 'step 2: which piece');
  await page.click('#btnHint'); await sleep(300);
  ok(pattern('app.botHint.move', { move: '.+' }, { anchored: true }).test(await text('#botHintText')) && await page.$eval('#btnHint', b => b.disabled), 'step 3: the move, and no more steps');
  await page.click('#btnResign'); await sleep(500);
  ok(await text('#playStatus') === tr('app.players.finished', { score: '0-1', reason: tr('app.reasonShort.resigned'), result: tr('app.result.blackWins') }), 'resign acts at once, without asking; the result in words');
  ok(await toastShown() && await text('#toastText') === tr('app.players.resigned') && await text('#toastAction') === tr('common.undo'), '"You resigned · Undo"');
  ok(await visible('#btnPlayAgain') && await visible('#btnOtherGame') && !(await visible('#btnResign')), 'after resigning: Play again and Another bot or position');
  await page.click('#toastAction'); await sleep(500);
  ok(await text('#playStatus') === tr('app.players.turnYou.w') && !(await page.$eval('#btnResign', b => b.disabled)), 'Undo gives the turn back');
  ok(!(await visible('#btnPlayAgain')), 'and Play again goes away while the game goes on');
  // Resign again and play again: a new game against the same bot, from the start
  const gameBefore = await page.evaluate(() => document.querySelector('#gameTitle').value);
  await page.click('#btnResign'); await sleep(500);
  await page.click('#btnPlayAgain'); await sleep(800);
  ok(await text('#playStatus') === tr('app.players.turnYou.w') && await page.$$eval('#moveList .move', l => l.length) === 0, 'Play again starts a new game at once, your move');
  ok((await page.$eval('#sideB', s => s.value)).startsWith('bot:') && await visible('#btnResign') && !(await visible('#btnPlayAgain')), 'against the same bot');
  ok(!!gameBefore, `the finished game stays in the history ("${gameBefore}")`);
  await page.click('#btnResign'); await sleep(500);
  await page.click('#btnOtherGame'); await sleep(500);
  ok(await page.$eval('[data-view="new"]', b => b.classList.contains('active')), 'Another bot or position opens the Play tab');

  // ---------------------------------------------------------------- Analysis with an estimate and Cancel
  await page.click('[data-view="game"]'); await sleep(300);
  await clickImport(); await sleep(300);
  await page.evaluate(() => document.querySelector('#importTabs [data-src="pgn"]').click());
  await page.$eval('#pgnInput', e => { e.value = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 *'; e.dispatchEvent(new Event('input')); });
  await page.click('#btnLoadPgnOnly'); await sleep(800);
  ok(await page.$eval('#btnReview', b => b.offsetParent !== null) && await text('#btnReview') === tr('app.review.analyze'), '"Analyze" before analyzing');
  await page.click('#btnReview'); await sleep(400);
  ok(await visible('#reviewProgress') && await visible('#btnReviewCancel'), 'the analysis shows its progress with Cancel');
  await page.click('#btnReviewCancel'); await sleep(500);
  ok(!(await visible('#reviewProgress')), 'Cancel stops it');
  const after = await text('#btnReview');
  ok(after === tr('app.review.analyze') || pattern('app.review.analyzeNew', { count: '\\d+' }).test(after) || (await visible('#analyzedState')), `and it says what is left ("${after}")`);

  // ---------------------------------------------------------------- Keyboard only: history, a game, its moves, Settings and back
  await page.evaluate(() => document.activeElement?.blur());
  await ctrl('f');
  ok(await page.$eval('#historyPanel', e => e.classList.contains('open')) && await page.evaluate(() => document.activeElement?.id) === 'historySearch', 'Ctrl+F opens the history in the search box');
  let opened = false;
  for (let i = 0; i < 16 && !opened; i++) {
    await page.keyboard.press('Tab');
    opened = await page.evaluate(id => document.activeElement?.classList.contains('h-open') && document.activeElement.closest('.history-item').dataset.id === id, p6.id);
  }
  await page.keyboard.press('Enter'); await sleep(1000);
  ok(opened && await page.$$eval('#moveList [data-ply]', e => e.length) > 50, 'a saved game opens with the keyboard');
  let inList = false;
  for (let i = 0; i < 40 && !inList; i++) {
    await page.keyboard.press('Tab');
    inList = await page.evaluate(() => !!document.activeElement?.closest('#moveList'));
  }
  ok(inList, 'Tab reaches the move list (one stop)');
  await page.keyboard.press('Home'); await sleep(300);
  await page.keyboard.press('ArrowRight'); await sleep(200);
  await page.keyboard.press('ArrowRight'); await sleep(300);
  const walk = await page.evaluate(() => ({ active: document.querySelector('#moveList .move.active')?.dataset.ply, focus: document.activeElement?.dataset.ply }));
  ok(walk.active === '2' && walk.focus === '2', `the arrow keys walk the moves and the focus follows (${JSON.stringify(walk)})`);
  await page.keyboard.press('End'); await sleep(300);
  ok(await page.$eval('#moveList .move.active', e => e.nextElementSibling === null || !e.nextElementSibling.matches('[data-ply]')), 'End goes to the last move');
  await ctrl(',');
  ok(await page.$eval('#settingsDialog', d => d.open), 'Ctrl+, opens Settings');
  await page.keyboard.press('ArrowDown'); // in the search box: nothing moves on the board
  await page.keyboard.press('Escape'); await sleep(300);
  ok(!(await page.$eval('#settingsDialog', d => d.open)) && await page.evaluate(() => !!document.activeElement?.closest('#moveList')), 'Esc comes back to the move list');
  await page.keyboard.press('?'); await sleep(300);
  ok(await page.$eval('#shortcutsDialog', d => d.open) && await page.$$eval('#shortcutsTable tr', e => e.length) >= 10, '? opens the shortcut sheet');
  await page.keyboard.press('Escape'); await sleep(200);
  // Contact: a plain button at the right of the bar that opens the issues page (no menu)
  ok(await text('#btnContact') === tr('app.top.contact') && !(await page.$eval('#btnContact', b => b.hasAttribute('aria-haspopup'))), 'Contact is a labeled button, not a menu');
  const order = await page.$eval('.topbar', bar => [...bar.children].filter(e => getComputedStyle(e).display !== 'none').map(e => e.id || e.className).slice(-2));
  ok(order.join(' ') === 'btnSettings btnContact', `it is the last item at the right (${order.join(', ')})`);
  const newTab = new Promise(resolve => page.browser().once('targetcreated', target => resolve(target)));
  await page.click('#btnContact');
  const target = await Promise.race([newTab, sleep(3000).then(() => null)]);
  ok(target?.url() === 'https://github.com/Arzatar/chess-helper/issues', `it opens the issues page on GitHub (${target?.url()})`);
  if (target) await (await target.page())?.close().catch(() => {});
  // Keyboard shortcuts, formerly in the Help menu, are in Settings › Accessibility
  await openSettings(page, 'accessibility');
  await page.click('#btnShortcuts'); await sleep(300);
  ok(await page.$eval('#shortcutsDialog', d => d.open), 'Settings › Accessibility › See the shortcuts opens the shortcut sheet');
  await page.keyboard.press('Escape'); await sleep(200);
  ok(!(await page.$eval('#shortcutsDialog', d => d.open)) && await page.$eval('#settingsDialog', d => d.open), 'Esc comes back to Settings');
  await page.keyboard.press('Escape'); await sleep(200);

  // ---------------------------------------------------------------- The last view is remembered
  await page.click('[data-view="practice"]'); await sleep(800);
  await reload();
  ok(await page.$eval('[data-view="practice"]', b => b.classList.contains('active')) && await visible('#panelPractice'), 'the last view comes back after a restart');
  await page.click('[data-view="game"]'); await sleep(300);

  // ---------------------------------------------------------------- The old processor limit is carried over (engine off first: no work)
  await page.$eval('#engineToggle', c => { if (c.checked) c.click(); });
  await page.evaluate(() => localStorage.setItem('maxCpu', '0.5'));
  await reload();
  await page.$eval('#engineToggle', c => { if (c.checked) c.click(); });
  ok((await readSettings()).maxCpu === 0.5 && await page.evaluate(() => localStorage.getItem('maxCpu')) === null, 'the old "maxCpu" value moved into the settings');
  await openSettings(page, 'performance');
  ok(await page.$eval('#settingsDialog input[name="maxCpu"][value="0.5"]', r => r.checked), 'and Settings › Performance shows it');
  await shot('settings-performance');
  await page.keyboard.press('Escape'); await sleep(200);
};
