// Layout with the longer texts of each language: at small window sizes no tab, button or label in
// the top bar, the panels or the dialogs overflows or is cut off.
export default async ({ app, page, ok, sleep, seed, clickImport }) => {
  await seed('p6', { mine: 'w' });
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.click('#btnHistory'); await sleep(500);
  await page.$eval('.h-open', e => e.click()); await sleep(1000);

  // An element overflows when its content is wider than its box (cut off) or when it sticks out of
  // its area (the top bar, a panel, a dialog) or the window. Elements that truncate on purpose
  // (long game titles, names, file names) are left out.
  const overflowing = scope => page.evaluate(sel => {
    const TRUNCATE = '.h-open, .batch-text, .file-name, .who, .engine-title small';
    const root = document.querySelector(sel);
    const area = root.getBoundingClientRect();
    const left = Math.max(0, area.left) - 1, right = Math.min(innerWidth, area.right) + 1;
    const els = [root, ...root.querySelectorAll(
      'button, label, legend, summary, h2, h3, strong, .side-label, .tabs, .btn-row, .card-head, .palette-row, .setup-sides, .settings-row')];
    const outside = e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > right || r.left < left); };
    return els
      .filter(e => e.offsetParent !== null && !e.matches(TRUNCATE) && (e.scrollWidth > e.clientWidth + 1 || (e !== root && outside(e))))
      .map(e => `${e.id ? `#${e.id}` : e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? `.${e.className.trim().split(/\s+/).join('.')}` : '')} "${e.textContent.trim().slice(0, 30)}" (${e.scrollWidth} > ${e.clientWidth})`);
  }, scope);

  for (const [w, h] of [[960, 1000], [900, 700]]) {
    await page.setViewport({ width: w, height: h });
    await sleep(400);
    const check = async (what, scope) => {
      const bad = await overflowing(scope);
      ok(!bad.length, `${w}×${h} ${what}: nothing overflows${bad.length ? ` (${bad.join('; ')})` : ''}`);
    };
    await page.click('[data-view="game"]'); await sleep(400);
    await check('top bar', '.topbar');
    await check('Game panel', '#panelGame');
    await page.click('[data-view="new"]'); await sleep(400);
    await page.$eval('#panelNew details', d => { d.open = true; });
    await check('Play panel', '#panelNew');
    await page.click('[data-view="practice"]'); await sleep(1500);
    await check('Practice panel', '#panelPractice');
    await page.click('[data-view="game"]'); await sleep(300);
    await page.click('#btnHistory'); await sleep(500);
    await check('history', '#historyPanel');
    await page.click('#historyClose'); await sleep(300);
    await clickImport(); await sleep(300);
    await check('import dialog', '#importDialog');
    await page.evaluate(() => document.querySelector('#importTabs [data-src="pgn"]').click()); await sleep(200);
    await check('import dialog (PGN)', '#importDialog');
    await page.keyboard.press('Escape'); await sleep(200);
    await page.keyboard.down('Control'); await page.keyboard.press(','); await page.keyboard.up('Control');
    await sleep(300);
    await check('Settings', '#settingsDialog');
    await page.keyboard.press('Escape'); await sleep(200);
  }
};
