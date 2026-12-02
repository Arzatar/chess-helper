// Phase 2 of the redesign plan (docs): type scale, weights, accessible names and target sizes on
// every screen, with the real texts of each language. With E2E_SHOTS=<folder> it also saves
// screenshots of the three views at the 4 plan sizes, in the dark theme and with the light theme
// forced (it is not offered in Settings yet), to compare them by eye.
import { mkdir } from 'node:fs/promises';

const SIZES = [[1600, 1000], [1280, 800], [960, 1000], [900, 700]];

export default async ({ app, page, ok, sleep, seed, lang, clickImport }) => {
  await seed('p6', { mine: 'w' });
  await page.goto(app.base, { waitUntil: 'networkidle0' });
  await sleep(800);
  await page.click('#btnHistory'); await sleep(500);
  await page.$eval('.h-open', e => e.click()); await sleep(1000);
  await page.$eval('[data-ply="24"]', e => e.click()); await sleep(800);

  // What is on screen: text smaller than 12 px, weights other than 400/600, buttons without a
  // name, and targets under 24×24 (checkboxes and radios count with their label; moves in an
  // engine line are inline targets in a sentence, so only their height counts).
  const audit = () => page.evaluate(() => {
    const shown = e => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert]');
    };
    const name = e => (e.id ? `#${e.id}` : `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`) + ` "${e.textContent.trim().slice(0, 24)}"`;
    const out = { small: new Set(), weight: new Set(), unnamed: [], tiny: [] };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!n.textContent.trim() || !el || el.closest('option, script, style') || !shown(el)) continue;
      const s = getComputedStyle(el);
      if (parseFloat(s.fontSize) < 12) out.small.add(`${name(el)} ${s.fontSize}`);
      if (!['400', '600'].includes(s.fontWeight)) out.weight.add(`${name(el)} ${s.fontWeight}`);
    }
    const targets = 'button, select, textarea, summary, input:not([type=hidden]):not([hidden]), .pv-moves .mv, .move-list .move[data-ply]';
    for (const el of document.querySelectorAll(targets)) {
      const box = el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label') || el : el;
      if (!shown(box)) continue;
      if (el.matches('button') && !(el.getAttribute('aria-label') || el.textContent.trim())) out.unnamed.push(name(el));
      const r = box.getBoundingClientRect();
      const inline = el.matches('.pv-moves .mv');
      if (r.height < 23.5 || (!inline && r.width < 23.5)) out.tiny.push(`${name(box)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return { small: [...out.small], weight: [...out.weight], unnamed: out.unnamed, tiny: out.tiny };
  });

  const report = async where => {
    const a = await audit();
    ok(!a.small.length, `${where}: no text under 12 px${a.small.length ? ` (${a.small.join('; ')})` : ''}`);
    ok(!a.weight.length, `${where}: only weights 400 and 600${a.weight.length ? ` (${a.weight.join('; ')})` : ''}`);
    ok(!a.unnamed.length, `${where}: every button has an accessible name${a.unnamed.length ? ` (${a.unnamed.join('; ')})` : ''}`);
    ok(!a.tiny.length, `${where}: every target is at least 24×24${a.tiny.length ? ` (${a.tiny.join('; ')})` : ''}`);
  };

  for (const [w, h] of [[1600, 1000], [900, 700]]) {
    await page.setViewport({ width: w, height: h });
    await sleep(400);
    await page.click('[data-view="game"]'); await sleep(500);
    await report(`${w}×${h} Game`);
    await page.click('[data-view="new"]'); await sleep(500);
    await page.$eval('#panelNew details', d => { d.open = true; }); await sleep(200);
    await report(`${w}×${h} Play`);
    await page.click('[data-view="practice"]'); await sleep(1500);
    await report(`${w}×${h} Practice`);
    await page.click('[data-view="game"]'); await sleep(300);
    await page.click('#btnHistory'); await sleep(500);
    await report(`${w}×${h} history`);
    await page.click('#historyClose'); await sleep(300);
    await clickImport(); await sleep(300);
    await report(`${w}×${h} import dialog`);
    await page.evaluate(() => document.querySelector('#importTabs [data-src="pgn"]').click()); await sleep(200);
    await report(`${w}×${h} import dialog (PGN)`);
    await page.keyboard.press('Escape'); await sleep(200);
    await page.keyboard.down('Control'); await page.keyboard.press(','); await page.keyboard.up('Control');
    await sleep(300);
    await report(`${w}×${h} Settings`);
    await page.keyboard.press('Escape'); await sleep(200);
  }

  // The category icons and the chart take their colors from the CSS variables
  await page.setViewport({ width: 1600, height: 1000 });
  await page.click('[data-view="game"]'); await sleep(400);
  const fills = await page.$$eval('#commentCard .cls-icon circle:first-child', els => els.map(e => getComputedStyle(e).fill));
  ok(fills.length && fills.every(f => /^rgb\(/.test(f)), `category icons are filled from --cls-* (${fills.join(', ')})`);
  const ring = theme => page.evaluate(t => {
    if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    return getComputedStyle(document.querySelector('#commentCard .cls-icon circle:nth-child(3)')).stroke;
  }, theme);
  ok(await ring(null) === 'rgba(0, 0, 0, 0)' && await ring('light') !== 'rgba(0, 0, 0, 0)', 'the category ring shows only in the light theme');
  await ring(null);

  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => { if (t === 'light') document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme; }, theme);
    for (const [w, h] of SIZES) {
      await page.setViewport({ width: w, height: h });
      for (const view of ['game', 'new', 'practice']) {
        await page.click(`[data-view="${view}"]`); await sleep(view === 'practice' ? 1500 : 600);
        await page.screenshot({ path: `${dir}/${lang}-${theme}-${w}x${h}-${view}.png` });
      }
    }
  }
  await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  ok(true, `screenshots saved in ${dir}`);
};
