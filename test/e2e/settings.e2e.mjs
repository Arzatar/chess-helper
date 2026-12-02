// Settings: the interface language changes instantly (texts, accessible names, move letters and
// number formats, without reloading) and is remembered.
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { displaySan } from '../../public/js/notation.js';

export default async ({ app, page, ok, sleep, seed, text, lang, other, textIn, textPattern, decimalSep, switchLanguage }) => {
  const tr = { [lang]: textIn(lang), [other]: textIn(other) };

  if (lang === 'en') {
    // A fresh install (no settings and no saved games) starts in English
    await rm(join(app.dataDir, 'settings.json'), { force: true });
    await page.goto(app.base, { waitUntil: 'networkidle0' });
    await sleep(600);
    ok(await page.evaluate(() => document.documentElement.lang) === 'en', 'a fresh install starts in English');
  }

  // An analyzed game with knight moves, open at the end (the summary shows the accuracy)
  await seed('p6', { mine: 'w' });
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(600);
  await page.click('#btnHistory'); await sleep(500);
  await page.$eval('.h-open', e => e.click()); await sleep(1200);
  await page.keyboard.press('ArrowDown'); await sleep(500);

  // What the screen shows in a language: texts, accessible names, a knight move and a decimal number
  const knight = await page.$eval('#moveList .move[data-san^="N"]', e => e.dataset.san);
  const screen = () => page.evaluate(() => ({
    lang: document.documentElement.lang,
    play: document.querySelector('[data-view="new"]').textContent.trim(),
    review: document.querySelector('#btnImport').textContent.trim(),
    settingsLabel: document.querySelector('#btnSettings').getAttribute('aria-label'),
    knight: document.querySelector('#moveList .move[data-san^="N"] span').textContent.trim(),
    accuracy: document.querySelector('.acc-box.white').textContent.trim(),
    accuracyLabel: document.querySelector('#keyAcc .label').textContent.trim(), // compact summary (Phase 4)
    status: document.querySelector('#playStatus').textContent.trim(),
  }));
  const expectScreen = async (l, when) => {
    const s = await screen();
    ok(s.lang === l, `${when}: <html lang="${l}">`);
    ok(s.play === tr[l]('app.tabs.play') && s.review === tr[l]('app.review.import'), `${when}: tab and button texts ("${s.play}", "${s.review}")`);
    ok(s.settingsLabel === tr[l]('app.settings.open'), `${when}: accessible names ("${s.settingsLabel}")`);
    ok(s.knight === displaySan(knight, { lang: l }), `${when}: move letters (${knight} shown as "${s.knight}")`);
    ok(new RegExp(`^\\d+\\${decimalSep(l)}\\d$`).test(s.accuracy) && s.accuracyLabel === tr[l]('app.summary.accuracy'), `${when}: number format ("${s.accuracyLabel} ${s.accuracy}")`);
    return s;
  };
  const before = await expectScreen(lang, `starts in ${lang}`);

  // Ctrl+, opens Settings with the current language selected; choosing the other one changes the
  // screen without reloading
  await page.keyboard.down('Control'); await page.keyboard.press(','); await page.keyboard.up('Control');
  await sleep(300);
  ok(await page.$eval('#settingsDialog', d => d.open), 'Ctrl+, opens Settings');
  ok(await page.$eval(`#settingsDialog input[value="${lang}"]`, r => r.checked), `${lang} is selected`);
  await page.evaluate(() => { window.notReloaded = true; });
  await page.click(`#settingsDialog input[value="${other}"]`);
  await sleep(500);
  ok(await text('#settingsTitle') === tr[other]('app.settings.title'), 'the open dialog changes at once');
  await page.keyboard.press('Escape');
  await sleep(200);
  const after = await expectScreen(other, `switched to ${other}`);
  ok(await page.evaluate(() => window.notReloaded === true), 'without reloading the page');
  ok(before.knight !== after.knight || knight[0] !== 'N', `the knight letter changes (${before.knight} → ${after.knight})`);
  ok(before.status !== after.status, `dynamic texts are redrawn too ("${before.status}" → "${after.status}")`);

  // Remembered after a restart (reload)
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(600);
  ok(await page.evaluate(() => document.documentElement.lang) === other && await text('[data-view="new"]') === tr[other]('app.tabs.play'), 'the language survives a restart');

  // And back
  await switchLanguage(lang);
  ok(await text('[data-view="new"]') === tr[lang]('app.tabs.play'), `back to ${lang}`);

  // Practice is redrawn too, including the exercise built from the explanations
  await page.click('[data-view="practice"]');
  await page.waitForFunction(() => document.querySelector('#practiceStats').dataset.total, { timeout: 60000 });
  await sleep(500);
  const practiceText = async l => {
    const total = +(await page.$eval('#practiceStats', e => e.dataset.total));
    if (!total) return await text('#practiceTask') === tr[l]('app.practice.noneYet');
    return textPattern(l, 'app.practice.stats', {}, { anchored: true }).test(await text('#practiceStats'))
      && textPattern(l, 'app.practice.total', { count: total }, { anchored: true }).test(await text('#practiceTotal'))
      && textPattern(l, 'app.practice.source').test(await text('#practiceSource'))
      && await text('#btnPracticeHint') === tr[l]('app.practice.hint');
  };
  ok(await practiceText(lang), `Practice in ${lang}`);
  await switchLanguage(other);
  await sleep(1000);
  ok(await practiceText(other), `Practice switches to ${other}`);
};
