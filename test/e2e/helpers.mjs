// Shared helpers for the end-to-end (browser) tests: a real server with temporary data, a headless
// Chrome page, saved games seeded from the reference fixtures, the interface texts of each
// language (read from the catalogs, never written here), and small utilities.
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import puppeteer from 'puppeteer-core';
import { startServer } from '../../server/server.js';
import { createHistory } from '../../server/history.js';
import { createGame, recordAnalysis, positions, withSummary, replay, analysisResults } from '../../public/js/game.js';
import { analyzeGame } from '../../public/js/eval.js';
import { t, lookup, intlLocale } from '../../public/js/i18n.js';

const FIXTURES = new URL('../fixtures/', import.meta.url);
export const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export const PACKAGE_VERSION = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version;

/**
 * Starts the app server on a free port with an empty temporary data folder. With `language`, the
 * settings file is written before the page loads, so the app starts in that language (as an
 * install that already showed the board tip and this version's "What's new"). `settings` writes
 * exactly that file instead, and `version` makes the server report another app version.
 */
export async function startApp({ language = null, settings = null, version = undefined } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'chess-helper-e2e-'));
  const file = settings ?? (language ? { language, boardTipSeen: true, seenVersion: version ?? PACKAGE_VERSION } : null);
  if (file) await writeFile(join(dataDir, 'settings.json'), JSON.stringify(file));
  const srv = await startServer({ port: 0, dataDir, hash: 64, maxCpu: 0.25, version });
  return {
    base: srv.url,
    dataDir,
    history: createHistory(join(dataDir, 'games')),
    async stop() {
      srv.stop();
      await sleep(300);
      await rm(dataDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

/** Headless Chrome page that records page errors, console errors and unexpected dialogs. */
export async function openBrowser({ width = 1600, height = 1000 } = {}) {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width, height } });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('dialog', d => { errors.push(`dialog: ${d.message()}`); d.dismiss(); });
  return { browser, page, errors };
}

/**
 * Saves a reference game (test/fixtures/<id>.pgn + its Stockfish analysis) as an imported,
 * fully analyzed game, as if it had been imported and reviewed in the app.
 */
export async function seedFixture(history, id, { mine = 'w', now = Date.now() } = {}) {
  const chess = new Chess();
  chess.loadPgn(await readFile(new URL(`${id}.pgn`, FIXTURES), 'utf8'));
  const hist = chess.history({ verbose: true });
  let game = createGame({
    source: 'import', headers: chess.getHeaders(), startFen: hist[0].before,
    moves: hist.map(m => m.from + m.to + (m.promotion || '')), now,
  });
  const results = JSON.parse(await readFile(new URL(`${id}-analysis.json`, FIXTURES), 'utf8'));
  game = recordAnalysis(game, positions(game).map((fen, i) => ({ fen, result: results[i] })), 20, now);
  game = { ...game, mine };
  const ratings = { w: +game.headers.WhiteElo, b: +game.headers.BlackElo };
  const a = analyzeGame({ startFen: game.startFen, moves: replay(game), ratings }, analysisResults(game), null);
  await history.save(withSummary(game, { accuracy: a.accuracy, opening: null }));
  return game;
}

/** Minimal assertion log: prints ✔/✖ and remembers failures. */
export function checker(suite) {
  const failures = [];
  const ok = (cond, msg) => {
    console.log(`  ${cond ? '✔' : '✖'} ${msg}`);
    if (!cond) failures.push(`${suite}: ${msg}`);
  };
  return { ok, failures };
}

export const text = (page, sel) => page.$eval(sel, e => e.innerText.replace(/\s+/g, ' ').trim());
/** Opens the Import dialog from where it is: "Start here" on a first run, the analysis card otherwise. */
export const clickImport = async page => page.click((await visible(page, '#startHere')) ? '#btnStartImport' : '#btnImport');
export const visible = (page, sel) => page.$eval(sel, e => !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none').catch(() => false);

// ---------------------------------------------------------------- Interface texts by language
const stripTags = s => s.replace(/<[^>]+>/g, '');

/** The text a key shows in `lang`, without HTML tags (as innerText reads it). */
export const textIn = lang => (key, values = {}) => stripTags(t(key, values, lang));

/**
 * A RegExp that matches the text of `key` in `lang`. Each placeholder becomes the regex source
 * given in `values` (numbers match literally) or ".+?" when it is not given.
 */
export function textPattern(lang, key, values = {}, { anchored = false } = {}) {
  let entry = lookup(key, lang);
  if (entry && typeof entry === 'object') entry = entry[new Intl.PluralRules(intlLocale(lang)).select(Number(values.count ?? 0))] ?? entry.other;
  if (typeof entry !== 'string') throw new Error(`No text for ${key} in ${lang}`);
  const source = stripTags(entry).split(/(\{\w+\})/).map(part => {
    const name = part.match(/^\{(\w+)\}$/)?.[1];
    if (!name) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const v = values[name];
    return v === undefined ? '.+?' : typeof v === 'number' ? String(v) : v;
  }).join('');
  return new RegExp(anchored ? `^${source}$` : source);
}

/** Decimal separator of a language ("." / ","). */
export const decimalSep = lang => new Intl.NumberFormat(intlLocale(lang)).format(1.5).replace(/\d/g, '');

/** Opens Settings with Ctrl+, (as a person would) on one of its categories. */
export async function openSettings(page, cat = 'general') {
  await page.keyboard.down('Control'); await page.keyboard.press(','); await page.keyboard.up('Control');
  await sleep(300);
  await page.click(`#settingsNav [data-cat="${cat}"]`);
  await sleep(100);
}

/** Changes the language from Settings › General, as a person would, and closes it. */
export async function switchLanguage(page, lang) {
  await openSettings(page, 'general');
  await page.click(`#settingsDialog input[value="${lang}"]`);
  await sleep(500);
  await page.keyboard.press('Escape');
  await sleep(200);
}
