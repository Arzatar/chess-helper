// Shared helpers for the end-to-end (browser) tests: a real server with temporary data, a headless
// Chrome page, saved games seeded from the reference fixtures, and small utilities.
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import puppeteer from 'puppeteer-core';
import { startServer } from '../../server/server.js';
import { createHistory } from '../../server/historial.js';
import { createGame, recordAnalysis, positions, withSummary, replay, analysisResults } from '../../public/js/partida.js';
import { analyzeGame } from '../../public/js/eval.js';

const FIXTURES = new URL('../fixtures/', import.meta.url);
export const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Starts the app server on a free port with an empty temporary data folder. */
export async function startApp() {
  const dataDir = await mkdtemp(join(tmpdir(), 'chess-helper-e2e-'));
  const srv = await startServer({ port: 0, dataDir, hash: 64, maxCpu: 0.25 });
  return {
    base: srv.url,
    dataDir,
    history: createHistory(join(dataDir, 'partidas')),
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
  const results = JSON.parse(await readFile(new URL(`${id}-analisis.json`, FIXTURES), 'utf8'));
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
export const visible = (page, sel) => page.$eval(sel, e => !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none').catch(() => false);
