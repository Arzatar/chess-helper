// Settings: the interface language changes instantly and is remembered.
export default async ({ app, page, ok, sleep, text }) => {
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(600);
  // A fresh install (no saved games) starts in English
  ok(await page.evaluate(() => document.documentElement.lang) === 'en', 'a fresh install starts in English');
  ok(await text('[data-view="new"]') === 'Play', 'the Play tab');

  // Ctrl+, opens Settings; choosing Español changes the texts without reloading
  await page.keyboard.down('Control'); await page.keyboard.press(','); await page.keyboard.up('Control');
  await sleep(300);
  ok(await page.$eval('#settingsDialog', d => d.open), 'Ctrl+, opens Settings');
  ok(await page.$eval('#settingsDialog input[value="en"]', r => r.checked), 'English is selected');
  await page.click('#settingsDialog input[value="es"]');
  await sleep(500);
  ok(await text('[data-view="new"]') === 'Jugar' && await text('#settingsTitle') === 'Ajustes', 'texts switch to Spanish at once');
  ok(await page.evaluate(() => document.documentElement.lang) === 'es', '<html lang> follows');
  ok(await page.$eval('#btnSettings', b => b.getAttribute('aria-label')) === 'Ajustes (Ctrl+,)', 'accessible names too');

  // Remembered after a restart (reload)
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(600);
  ok(await text('[data-view="new"]') === 'Jugar', 'the language survives a restart');
};
