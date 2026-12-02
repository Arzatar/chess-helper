// Runs the end-to-end tests: `npm run e2e` (all) or `npm run e2e -- phase0` (files whose name
// contains "phase0"). Each *.e2e.mjs file exports `default async ({ app, page, ok, ... })` and gets
// its own server with empty temporary data and its own headless Chrome. Needs Chrome installed
// (CHROME_PATH to override) and Stockfish in engine/ (npm run setup); it doesn't run on GitHub.
import { readdir } from 'node:fs/promises';
import { startApp, openBrowser, checker, sleep, text, visible, seedFixture } from './helpers.mjs';

const filter = process.argv[2] || '';
const dir = new URL('./', import.meta.url);
const files = (await readdir(dir)).filter(f => f.endsWith('.e2e.mjs') && f.includes(filter)).sort();
if (!files.length) {
  console.error(`No end-to-end tests match "${filter}"`);
  process.exit(1);
}

const failures = [];
for (const file of files) {
  console.log(`\n${file}`);
  const app = await startApp();
  const { browser, page, errors } = await openBrowser();
  const { ok, failures: suiteFailures } = checker(file);
  try {
    const { default: run } = await import(new URL(file, dir));
    await run({
      app, page, ok, sleep, errors, seed: (id, opts) => seedFixture(app.history, id, opts),
      text: sel => text(page, sel), visible: sel => visible(page, sel),
    });
    ok(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } catch (err) {
    suiteFailures.push(`${file}: ${err.stack || err}`);
    console.log(`  ✖ crashed: ${err.message}`);
  } finally {
    await browser.close().catch(() => {});
    await app.stop();
  }
  failures.push(...suiteFailures);
}

console.log(failures.length ? `\n${failures.length} failed:\n- ${failures.join('\n- ')}` : '\nAll end-to-end tests passed');
process.exit(failures.length ? 1 : 0);
