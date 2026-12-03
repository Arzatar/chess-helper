// Phase 7 (polish): move sounds (checked through the audio calls), the "Your move" field with a
// whole game typed in each language, screen-reader announcements, "Describe", "Threat" (X),
// figurine notation, and the board with Windows high contrast and reduced motion emulated.
// With E2E_SHOTS=<folder> it also saves screenshots.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openSettings } from './helpers.mjs';

export default async ({ app, page, ok, sleep, text, visible, lang, tr, pattern }) => {
  const shots = process.env.E2E_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/${lang}-${name}.png` }); };
  const readSettings = async () => JSON.parse(await readFile(join(app.dataDir, 'settings.json'), 'utf8'));
  // Every sound played, by file name ("move", "capture", "check"), without real audio
  await page.evaluateOnNewDocument(() => {
    window.soundLog = [];
    HTMLMediaElement.prototype.play = function play() { window.soundLog.push(this.src.split('/').pop().replace('.wav', '')); return Promise.resolve(); };
  });
  const sounds = () => page.evaluate(() => window.soundLog.slice());
  const clearSounds = () => page.evaluate(() => { window.soundLog.length = 0; });
  const moves = () => page.$$eval('#moveList .move', l => l.length);
  const type = async san => {
    await page.$eval('#typeMove', e => { e.value = ''; });
    await page.click('#typeMove');
    await page.keyboard.type(san);
    await sleep(100);
  };
  const play = async san => {
    const n = await moves();
    await type(san);
    await page.keyboard.press('Enter');
    await page.waitForFunction(m => document.querySelectorAll('#moveList .move').length > m, { timeout: 5000 }, n).catch(() => {});
    await sleep(150);
  };
  const L = lang === 'es' ? { N: 'C', Q: 'D', B: 'A', R: 'T', K: 'R' } : { N: 'N', Q: 'Q', B: 'B', R: 'R', K: 'K' };
  const local = san => san.replace(/[KQRBN]/g, p => L[p]);
  const words = (piece, from, to, takes = false) => tr(takes ? 'app.access.takes' : 'app.access.moves', { piece: tr(`app.access.piece.${piece}`), from, to });

  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  // Sounds start off; they are turned on here for the checks that follow
  await openSettings(page, 'general');
  ok(!(await page.$eval('#settingsDialog input[name="sounds"]', i => i.checked)), 'Sounds are off by default');
  await page.click('#settingsDialog [data-setting="sounds"] .switch'); await sleep(300);
  await page.keyboard.press('Escape'); await sleep(200);
  ok((await readSettings()).sounds === true, 'and can be turned on');
  ok(await page.$eval('#board', b => b.getAttribute('role') === 'img') && await page.$eval('#board', b => b.getAttribute('aria-label')) === tr('app.board.name', { turn: tr('app.access.whiteToMove') }),
    'the board is named, with whose turn it is');

  // ---------------------------------------------------------------- Typing: preview, errors, a whole game
  await type(local('Nf3'));
  ok(await text('#boardMessage') === tr('app.access.preview', { move: words('n', 'g1', 'f3') }), `the field says the move in words before playing it ("${await text('#boardMessage')}")`);
  await type('Nf6');
  ok(await text('#boardMessage') === tr('app.access.illegal', { text: 'Nf6' }) && await page.$eval('#boardMessage', e => e.classList.contains('error')), 'an illegal move is explained inline');
  await type('hello');
  ok(await text('#boardMessage') === tr('app.access.unknown', { text: 'hello' }), 'text that is not a move too');
  await page.keyboard.press('Enter'); await sleep(200);
  ok(await moves() === 0, 'and Enter plays nothing');
  await shot('type-error');

  // A free game typed to the end (fool's mate), in the letters of the interface language;
  // e4 / exd5 / Qxd5 first, for the capture and check sounds
  await clearSounds();
  for (const san of ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qe5+']) await play(local(san));
  ok(await moves() === 6, 'six typed moves are on the move list');
  const heard = await sounds();
  ok(heard.join(' ') === 'move move capture capture move check', `one sound per move: move, capture, check ("${heard.join(' ')}")`);
  ok(pattern('app.access.announce', { side: tr('common.black'), move: '.+' }).test(await page.$eval('#boardAnnounce', e => e.textContent)), 'the last move is announced for screen readers');
  ok(await page.$eval('#typeMove', e => e.value === ''), 'the field is emptied after playing');

  // Navigating never sounds
  await clearSounds();
  await page.keyboard.press('Escape');
  await page.click('#btnPrev'); await sleep(150);
  await page.keyboard.press('ArrowLeft'); await sleep(150);
  await page.keyboard.press('Home'); await sleep(150);
  await page.keyboard.press('ArrowRight'); await sleep(150);
  await page.keyboard.press('End'); await sleep(150);
  await page.$eval('#moveList [data-ply="3"]', e => e.click()); await sleep(150);
  ok((await sounds()).length === 0, 'stepping through the game (buttons, arrows, move list) plays no sound');
  await page.keyboard.press('End'); await sleep(200);

  // ---------------------------------------------------------------- Describe
  await page.click('#btnDescribe'); await sleep(200);
  const described = await text('#boardMessage');
  ok(described.startsWith(tr('app.access.side', { side: tr('common.white'), pieces: '' }).replace(/\.$/, '').trim()) && described.endsWith(tr('app.access.whiteToMove')),
    `"Describe" lists the pieces and the turn ("${described.slice(0, 60)}…")`);
  ok(described.includes(`${tr('app.access.one.k')} e1`) && described.includes(`${tr('app.access.many.p')} a2`), 'by kind and square');
  await shot('describe');

  // ---------------------------------------------------------------- Threat (X), one move back (no check there)
  await page.keyboard.press('ArrowLeft'); await sleep(200);
  await page.keyboard.press('x');
  await page.waitForFunction(() => document.querySelector('#boardMessage').classList.contains('threat'), { timeout: 20000 }).catch(() => {});
  ok(await page.$eval('#btnThreat', b => b.getAttribute('aria-pressed')) === 'true' && await text('#btnThreat') === tr('app.board.threatHide'), 'X shows the threat; the button says how to hide it');
  ok(pattern('app.threat.text', { side: tr('app.threat.side.white'), move: '\\S+', words: '.+' }).test(await text('#boardMessage')), `the threat is named in words ("${await text('#boardMessage')}")`);
  ok(await page.$$eval('.cg-wrap svg.cg-shapes line, .cg-wrap svg.cg-shapes path', l => l.length) > 0, 'and drawn as an arrow');
  await shot('threat');
  await page.keyboard.press('x'); await sleep(300);
  ok(await page.$eval('#btnThreat', b => b.getAttribute('aria-pressed')) === 'false' && await text('#boardMessage') === '', 'X again hides it');
  await page.keyboard.press('x');
  await page.waitForFunction(() => document.querySelector('#boardMessage').classList.contains('threat'), { timeout: 20000 }).catch(() => {});
  await page.keyboard.press('End'); await sleep(300);
  ok(await page.$eval('#btnThreat', b => b.getAttribute('aria-pressed')) === 'false' && await text('#boardMessage') === '', 'moving to another position clears the threat');

  // ---------------------------------------------------------------- Figurines
  await openSettings(page, 'board');
  ok(await page.$eval('#notationExample', (e, nf3) => e.textContent.includes(nf3) && !e.querySelector('.fig'), local('Nf3')), 'Letters: the example uses the letters of the language');
  await page.click('#settingsDialog input[name="notation"][value="figurines"]'); await sleep(300);
  ok(await page.$$eval('#notationExample .fig', l => l.length) === 4, 'Figurines: the example changes at once');
  await shot('settings-notation');
  await page.keyboard.press('Escape'); await sleep(200);
  const fig = await page.$eval('#moveList', e => ({ figs: e.querySelectorAll('.fig').length, text: e.innerText }));
  ok(fig.figs >= 3 && fig.text.includes(local('Qxd5')), `the move list draws the pieces and keeps the letters for copying (${fig.figs} pieces)`);
  ok((await readSettings()).notation === 'figurines', 'saved in settings.json');
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(800);
  await page.waitForFunction(() => document.querySelectorAll('#pvLines .fig').length > 0, { timeout: 20000 }).catch(() => {});
  ok(await page.$$eval('#pvLines .fig', l => l.length) > 0, 'still there after reloading, in the engine lines too');
  await shot('figurines');
  if (shots) await (await page.$('#pvLines')).screenshot({ path: `${shots}/${lang}-figurines-lines.png` });
  await play(local('Nf3'));
  ok(await page.$$eval('#moveList .fig', l => l.length) === 1, 'and in the move list');
  await openSettings(page, 'board');
  await page.click('#settingsDialog [data-reset="notation"]'); await sleep(300);
  await page.keyboard.press('Escape'); await sleep(200);
  ok(await page.$$eval('#moveList .fig', l => l.length) === 0, 'Reset brings the letters back');

  // ---------------------------------------------------------------- Sounds off
  await openSettings(page, 'general');
  await page.click('#settingsDialog [data-reset="sounds"]'); await sleep(300);
  await page.keyboard.press('Escape'); await sleep(200);
  ok(!('sounds' in await readSettings()), 'Reset turns Sounds off again (the default)');
  await clearSounds();
  await play('e5');
  const off = { moves: await moves(), sounds: await sounds() };
  ok(off.moves === 2 && off.sounds.length === 0, `with sounds off, a move plays none (${JSON.stringify(off)})`);
  await openSettings(page, 'general');
  await page.click('#settingsDialog [data-setting="sounds"] .switch'); await sleep(300);
  await page.keyboard.press('Escape'); await sleep(200);

  // ---------------------------------------------------------------- A game against a bot, typed
  await page.click('[data-view="new"]'); await sleep(400);
  await page.select('#newSideB', await page.$eval('#newSideB', s => [...s.options].find(o => o.value.startsWith('bot:')).value));
  await page.click('#btnStart'); await sleep(600);
  await clearSounds();
  await play('e4');
  await page.waitForFunction(() => document.querySelectorAll('#moveList .move').length >= 2, { timeout: 20000 }).catch(() => {});
  await sleep(300);
  ok((await sounds()).length === 2, `your move and the bot's reply both sound (${(await sounds()).join(' ')})`);
  ok(pattern('app.access.announce', { side: tr('common.black'), move: '.+' }).test(await page.$eval('#boardAnnounce', e => e.textContent)), "the bot's move is announced");
  await type('e5');
  const myTurn = await page.$eval('#boardMessage', e => e.textContent);
  ok(myTurn.length > 0, 'the field answers in a bot game too');

  // ---------------------------------------------------------------- Fool's mate typed, to the end
  await page.click('[data-view="new"]'); await sleep(400);
  await page.select('#newSideB', await page.$eval('#newSideB', s => 'human'));
  await page.click('#btnStart'); await sleep(600);
  for (const san of ['f3', 'e5', 'g4', 'Qh4#']) await play(local(san));
  await sleep(800);
  ok(await moves() === 4 && pattern('app.players.finished', { score: '0-1', reason: '.+', result: tr('app.result.blackWins') }).test(await page.$eval('#boardAnnounce', e => e.textContent)),
    `a whole game typed in ${lang}; the end is announced ("${await page.$eval('#boardAnnounce', e => e.textContent)}")`);
  await type('a3');
  ok(await page.$eval('#typeMove', e => !e.disabled), 'the field stays usable after the end');

  // ---------------------------------------------------------------- High contrast and reduced motion
  await page.emulateMediaFeatures([{ name: 'forced-colors', value: 'active' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
  await sleep(300);
  const hc = await page.evaluate(() => {
    const board = document.querySelector('cg-board');
    const cs = getComputedStyle(board);
    const btn = getComputedStyle(document.querySelector('#btnFlip'));
    return { adjust: getComputedStyle(document.querySelector('.cg-wrap')).forcedColorAdjust, bg: cs.backgroundImage, transition: btn.transitionDuration };
  });
  ok(hc.adjust === 'none' && hc.bg !== 'none', `with forced colors the board keeps its squares (${hc.adjust})`);
  ok(hc.transition.split(',').every(d => parseFloat(d) <= 0.001), `and there are no transitions (${hc.transition})`);
  await shot('high-contrast');
  await page.emulateMediaFeatures([]);
  ok(!(await visible('#banner')), 'no error banner');
};
