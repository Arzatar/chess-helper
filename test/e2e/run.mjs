// Runs the end-to-end tests: `npm run e2e` (all) or `npm run e2e -- phase0` (files whose name
// contains "phase0"). Every suite runs once per interface language (English, then Spanish); set
// E2E_LANG=es (or en) to run only one. Each *.e2e.mjs file exports
// `default async ({ app, page, ok, lang, tr, pattern, ... })` and gets its own server with empty
// temporary data (already set to that language) and its own headless Chrome. Suites check
// structure and data attributes, or compare with the catalog texts (tr, pattern), never with
// texts written in the test. Needs Chrome installed (CHROME_PATH to override) and Stockfish in
// engine/ (npm run setup); it doesn't run on GitHub.
import { readdir } from 'node:fs/promises';
import { LANGUAGES } from '../../public/js/i18n.js';
import {
  startApp, openBrowser, checker, sleep, text, visible, seedFixture, textIn, textPattern, decimalSep, switchLanguage, clickImport,
} from './helpers.mjs';

const filter = process.argv[2] || '';
const languages = process.env.E2E_LANG ? process.env.E2E_LANG.split(',') : LANGUAGES;
const dir = new URL('./', import.meta.url);
const files = (await readdir(dir)).filter(f => f.endsWith('.e2e.mjs') && f.includes(filter)).sort();
if (!files.length) {
  console.error(`No end-to-end tests match "${filter}"`);
  process.exit(1);
}

const failures = [];
for (const lang of languages) {
  for (const file of files) {
    const name = `${file} [${lang}]`;
    console.log(`\n${name}`);
    const app = await startApp({ language: lang });
    const { browser, page, errors } = await openBrowser();
    const { ok, failures: suiteFailures } = checker(name);
    try {
      const { default: run } = await import(new URL(file, dir));
      await run({
        app, page, ok, sleep, errors, seed: (id, opts) => seedFixture(app.history, id, opts),
        text: sel => text(page, sel), visible: sel => visible(page, sel),
        lang, other: LANGUAGES.find(l => l !== lang),
        tr: textIn(lang), pattern: (key, values, opts) => textPattern(lang, key, values, opts),
        textIn, textPattern, decimalSep, switchLanguage: l => switchLanguage(page, l),
        clickImport: () => clickImport(page),
      });
      ok(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
    } catch (err) {
      suiteFailures.push(`${name}: ${err.stack || err}`);
      console.log(`  ✖ crashed: ${err.message}`);
    } finally {
      await browser.close().catch(() => {});
      await app.stop();
    }
    failures.push(...suiteFailures);
  }
}

console.log(failures.length ? `\n${failures.length} failed:\n- ${failures.join('\n- ')}` : '\nAll end-to-end tests passed');
process.exit(failures.length ? 1 : 0);
