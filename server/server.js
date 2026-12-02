import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { Engine, PRIORITY } from './engine.js';
import { ResourceGovernor, pickHashMB, MEM_RESERVE_MB } from './resources.js';
import { stopPowerHelper } from './power.js';
import { createHistory, historyRouter, jsonFileRouter, migrateDataDir } from './history.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const ENGINE_MB = 260; // measured memory of each extra review engine (neural network + small hash)

/**
 * Starts the local server (interface + engines). Used by the desktop app and by `npm run web`.
 * opts: { port, enginePath, dataDir, hash, maxCpu, portFallback, onFatal }
 *   dataDir: folder where the app's data is saved (the history goes in dataDir/games)
 *   portFallback: if the port is taken, use any free one (desktop app)
 *   onFatal(error): called if a main engine dies; the caller decides what to do. The error has
 *     an English message, code 'engine-crashed' and exitCode (the catalogs' server.json has the text).
 * Errors thrown while starting have a code too: 'engine-missing' (with path) or 'port-in-use' (with port).
 * Returns { port, url, stop() }.
 */
export async function startServer({
  port = 3777,
  enginePath = join(root, 'engine', 'stockfish.exe'),
  dataDir = join(root, 'data'),
  hash = 0,
  maxCpu = 0,
  portFallback = false,
  onFatal = err => console.error(err.message),
} = {}) {
  const ENGINE_PATH = enginePath;
  let stopping = false;

  const ANALYSIS_HASH = hash || pickHashMB(); // MB, from the free RAM at start
  if (!existsSync(ENGINE_PATH)) {
    throw Object.assign(new Error(`Stockfish not found at ${ENGINE_PATH}. Run first: npm run setup`), { code: 'engine-missing', path: ENGINE_PATH });
  }

  const analysis = new Engine(ENGINE_PATH, { Threads: 1, Hash: ANALYSIS_HASH });
  const bot = new Engine(ENGINE_PATH, { Threads: 1, Hash: 128 });
  await Promise.all([analysis.start(), bot.start()]);
  for (const e of [analysis, bot]) {
    e.on('exit', exitCode => {
      if (stopping) return;
      onFatal(Object.assign(new Error(`Stockfish exited unexpectedly (code ${exitCode}).`), { code: 'engine-crashed', exitCode }));
    });
  }

  // To review whole games it pays to use several 1-thread engines, each on a different position:
  // in short searches this scales much better than a single engine with every thread.
  // The number of engines is adjusted live to the free CPU and RAM.
  class ReviewPool {
    constructor() {
      this.engines = [];
      this.busy = new Set();
      this.idleTimer = null;
      this.closedThreadMs = 0; // CPU used by engines already closed
    }

    /** How many engines may work now, given free CPU and free RAM (at most half of the spare RAM). */
    limit() {
      const byMem = this.engines.length + Math.floor(((governor.freeMB - MEM_RESERVE_MB) * 0.5) / ENGINE_MB);
      return Math.max(1, Math.min(governor.threads, byMem));
    }

    spawn() {
      // "Below normal" and not "idle": on Windows 11 the idle priority turns on efficiency mode
      // (slow cores and low clock speed) even when the CPU is free
      const e = new Engine(ENGINE_PATH, { Threads: 1, Hash: 16 }, { priority: PRIORITY.belowNormal });
      e.ready = e.start();
      e.on('exit', () => this.close(e));
      this.engines.push(e);
      return e;
    }

    close(e) {
      if (!this.engines.includes(e)) return;
      this.closedThreadMs += e.busyThreadMs; // so the measurement of our own CPU use never goes back
      this.engines = this.engines.filter(x => x !== e);
      this.busy.delete(e);
      e.quit();
    }

    retire(e) {
      this.close(e);
    }

    /** Evaluates every position; isValid() says whether the review is still wanted. */
    run(fens, depth, isValid, onResult) {
      clearTimeout(this.idleTimer);
      return new Promise(resolve => {
        let next = 0;
        const worker = async e => {
          this.busy.add(e);
          try {
            await e.ready;
            while (next < fens.length && isValid()) {
              // If the PC got busy (for example, a game was opened), this engine retires
              if (this.busy.size > this.limit()) { this.retire(e); break; }
              const i = next++;
              // 2 lines: the second best is used to detect "only moves" (Great)
              const r = await e.search({ fen: fens[i], go: `depth ${depth}`, multipv: 2 });
              if (!r || !isValid()) break;
              onResult(i, r);
            }
          } finally {
            this.busy.delete(e);
            if (!this.busy.size) { clearInterval(timer); this.release(); resolve(); }
          }
        };
        // If resources free up during the review, add engines
        const grow = () => {
          while (this.busy.size < this.limit() && next + this.busy.size < fens.length && isValid()) {
            worker(this.engines.find(x => !this.busy.has(x)) || this.spawn());
          }
        };
        const timer = setInterval(grow, 1000);
        grow();
      });
    }

    stop() {
      this.engines.forEach(e => e.stop());
    }

    // Closes the engines after a while without use to free memory
    release() {
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => {
        [...this.engines].forEach(e => this.close(e));
      }, 60_000);
    }

    get activeThreads() {
      return this.engines.reduce((n, e) => n + e.activeThreads, 0);
    }

    get busyThreadMs() {
      return this.engines.reduce((n, e) => n + e.busyThreadMs, this.closedThreadMs);
    }
  }
  const pool = new ReviewPool();

  const governor = new ResourceGovernor({
    maxShare: maxCpu || 0.75,
    ownThreads: () => analysis.activeThreads + bot.activeThreads + pool.activeThreads,
    ownThreadMs: () => analysis.busyThreadMs + bot.busyThreadMs + pool.busyThreadMs,
  });

  const eloOpt = bot.uciOptions.UCI_Elo || { min: 1320, max: 3190 };

  const app = express();
  app.use(express.static(join(root, 'public')));
  app.use('/vendor/chessground', express.static(join(root, 'node_modules/chessground')));
  app.use('/vendor/chess.js', express.static(join(root, 'node_modules/chess.js/dist/esm')));
  const { gamesDir, practiceFile } = await migrateDataDir(dataDir, { log: msg => console.log(msg) });
  app.use('/api/games', historyRouter(createHistory(gamesDir)));
  app.use('/api/practice', jsonFileRouter(practiceFile));
  // User settings (language…). The first time, people who already have saved games (they used a
  // Spanish-only version) keep Spanish; a fresh install starts in English. The choice is saved.
  const settingsFile = join(dataDir, 'settings.json');
  app.get('/api/settings', async (_req, res) => {
    try {
      res.json(JSON.parse(await readFile(settingsFile, 'utf8')));
    } catch {
      const used = (await readdir(gamesDir).catch(() => [])).some(f => f.endsWith('.json'));
      const settings = { language: used ? 'es' : 'en' };
      await writeFile(settingsFile, JSON.stringify(settings)).catch(() => {});
      res.json(settings);
    }
  });
  app.use('/api/settings', jsonFileRouter(settingsFile));

  app.get('/api/status', (_req, res) => {
    res.json({
      version: VERSION,
      engine: analysis.name,
      hash: ANALYSIS_HASH,
      eloMin: eloOpt.min,
      eloMax: eloOpt.max,
      resources: governor.state(),
    });
  });

  const UA = { 'User-Agent': 'chess-helper (local analyzer)' };
  // Errors from chess.com and Lichess go to the page as { error: code, site, detail? }:
  // 'user-not-found' (404), 'site-error' (the site answered with an error) or 'network' (no answer).
  const siteError = (res, site, err) => {
    console.error(`[import] ${site}: ${err.message}`);
    const code = err.code === 'site-error' ? 'site-error' : 'network';
    res.status(502).json({ error: code, site, detail: err.message });
  };
  const notOk = (site, r) => Object.assign(new Error(`${site} answered ${r.status}`), { code: 'site-error' });

  app.get('/api/chesscom/:user', async (req, res) => {
    try {
      const user = encodeURIComponent(req.params.user.trim().toLowerCase());
      const r = await fetch(`https://api.chess.com/pub/player/${user}/games/archives`, { headers: UA });
      if (r.status === 404) return res.status(404).json({ error: 'user-not-found', site: 'chess.com' });
      if (!r.ok) throw notOk('chess.com', r);
      const { archives } = await r.json();
      const games = [];
      // Goes through the most recent months until it has enough games
      for (const url of archives.slice(-3).reverse()) {
        const m = await (await fetch(url, { headers: UA })).json();
        games.push(...(m.games || []).filter(g => g.pgn && g.rules === 'chess').reverse());
        if (games.length >= 40) break;
      }
      res.json(games.slice(0, 60).map(g => ({
        source: 'chess.com',
        url: g.url,
        pgn: g.pgn,
        speed: g.time_class,
        date: g.end_time * 1000,
        white: { name: g.white.username, rating: g.white.rating, result: g.white.result },
        black: { name: g.black.username, rating: g.black.rating, result: g.black.result },
      })));
    } catch (err) {
      siteError(res, 'chess.com', err);
    }
  });

  app.get('/api/lichess/:user', async (req, res) => {
    try {
      const user = encodeURIComponent(req.params.user.trim());
      const r = await fetch(`https://lichess.org/api/games/user/${user}?max=40&pgnInJson=true&opening=true&clocks=true`, {
        headers: { ...UA, Accept: 'application/x-ndjson' },
      });
      if (r.status === 404) return res.status(404).json({ error: 'user-not-found', site: 'Lichess' });
      if (!r.ok) throw notOk('Lichess', r);
      const text = await r.text();
      const games = text.split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(g => g.variant === 'standard');
      const result = (g, color) => (g.winner ? (g.winner === color ? 'win' : g.status) : 'draw');
      res.json(games.map(g => ({
        source: 'lichess',
        url: `https://lichess.org/${g.id}`,
        pgn: g.pgn,
        speed: g.speed,
        date: g.createdAt,
        white: { name: g.players.white.user?.name || 'Anonymous', rating: g.players.white.rating, result: result(g, 'white') },
        black: { name: g.players.black.user?.name || 'Anonymous', rating: g.players.black.rating, result: result(g, 'black') },
      })));
    } catch (err) {
      siteError(res, 'Lichess', err);
    }
  });

  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  // ws forwards the HTTP server's errors here (for example, port in use). Without this handler the
  // forwarding throws, which prevents trying another port and leaves the app hanging with no window.
  wss.on('error', err => console.error(`[ws] ${err.message}`));

  let reviewToken = 0;
  let live = null; // live analysis in progress: { msg, send }

  // Starts (or restarts) the live analysis with the threads available right now.
  async function runLive(req) {
    live = req;
    const { msg, send } = req;
    const r = await analysis.search({
      fen: msg.fen, go: msg.depth ? `depth ${msg.depth}` : 'infinite', multipv: msg.multipv || 1,
      options: { Threads: governor.threads },
      onInfo: info => send({ type: 'info', id: msg.id, info }),
    });
    if (r && live === req) {
      live = null;
      send({ type: 'bestmove', id: msg.id, move: r.bestmove });
    }
  }

  let lastRetune = 0;
  governor.on('update', state => {
    const text = JSON.stringify({ type: 'resources', ...state });
    for (const c of wss.clients) if (c.readyState === c.OPEN) c.send(text);
    // If resources change a lot in the middle of a long analysis, restart it with another number of
    // threads (the hash table keeps what was computed, so no progress is lost).
    if (live && analysis.searching && Date.now() - lastRetune > 5000) {
      const have = analysis.current.Threads, want = governor.threads;
      if (want < have - 1 || want >= have + 4) {
        lastRetune = Date.now();
        runLive({ ...live });
      }
    }
  });

  wss.on('connection', ws => {
    const send = msg => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
    send({ type: 'resources', ...governor.state() });

    ws.on('message', async raw => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      try {
        switch (msg.type) {
          case 'analyze': {
            // Live analysis of one position; sends each "info" line as it arrives.
            reviewToken++;
            pool.stop();
            await runLive({ msg, send });
            break;
          }
          case 'stop':
            reviewToken++;
            live = null;
            analysis.stop();
            pool.stop();
            break;
          case 'review': {
            // Whole-game review: shares the positions among the pool's engines.
            const token = ++reviewToken;
            live = null;
            analysis.stop();
            await pool.run(msg.fens, msg.depth || 20, () => token === reviewToken, (i, r) => {
              const top = r.lines[0] || {};
              send({
                type: 'review', id: msg.id, index: i, score: top.score || null, best: r.bestmove, pv: top.pv || [], depth: top.depth,
                second: r.lines[1]?.score || null, secondMove: r.lines[1]?.pv?.[0] || null,
              });
            });
            if (token === reviewToken) send({ type: 'reviewDone', id: msg.id });
            break;
          }
          case 'botmove':
            send({ type: 'botmove', id: msg.id, ...(await botMove(msg)) });
            break;
          case 'newgame':
            bot.send('ucinewgame');
            break;
          case 'config':
            if (msg.maxCpu) governor.setMaxShare(+msg.maxCpu);
            break;
        }
      } catch (err) {
        console.error(err.stack || err);
        send({ type: 'error', id: msg.id, error: 'engine-error', detail: err.message });
      }
    });

    ws.on('close', () => { reviewToken++; live = null; analysis.stop(); pool.stop(); });
  });

  // Chooses the bot's move according to its level.
  async function botMove({ fen, elo }) {
    if (elo === 'max') {
      const r = await bot.search({ fen, go: 'movetime 2000', options: { Threads: Math.min(4, governor.threads), UCI_LimitStrength: false, 'Skill Level': 20 } });
      return { move: r?.bestmove ?? null }; // null: replaced by a newer request before it started
    }
    if (elo >= eloOpt.min) {
      // Range supported by Stockfish: its official strength limit, calibrated by Elo
      const r = await bot.search({
        fen, go: 'movetime 800',
        options: { Threads: 1, 'Skill Level': 20, UCI_LimitStrength: true, UCI_Elo: Math.min(elo, eloOpt.max) },
      });
      return { move: r?.bestmove ?? null };
    }
    // Below Stockfish's minimum: a shallow search with several candidates and a weighted random
    // choice (the lower the Elo, the more mistakes).
    const t = Math.max(0, Math.min(1, (elo - 400) / (eloOpt.min - 400))); // 0 = 400, 1 = SF minimum
    const depth = Math.round(1 + t * 5);
    const temperature = 260 - t * 190; // in centipawns
    const r = await bot.search({
      fen, go: `depth ${depth}`, multipv: elo <= 600 ? 12 : 8,
      options: { Threads: 1, UCI_LimitStrength: false, 'Skill Level': 20 },
    });
    if (!r) return { move: null };
    const cands = r.lines.filter(l => l?.pv?.length);
    if (!cands.length) return { move: r.bestmove };
    const turn = fen.split(' ')[1];
    const value = l => {
      const s = l.score;
      const v = s.mate != null ? (s.win === turn ? 10000 - Math.abs(s.mate) * 10 : -10000 + Math.abs(s.mate) * 10)
        : (turn === 'w' ? s.cp : -s.cp);
      return Math.max(-2000, Math.min(2000, v));
    };
    const best = Math.max(...cands.map(value));
    const weights = cands.map(l => Math.exp((value(l) - best) / temperature));
    let x = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < cands.length; i++) {
      x -= weights[i];
      if (x <= 0) return { move: cands[i].pv[0] };
    }
    return { move: cands[0].pv[0] };
  }

  const listen = p => new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(p, '127.0.0.1', () => { server.off('error', rej); res(server.address().port); });
  });
  let actualPort;
  try {
    actualPort = await listen(port);
  } catch (err) {
    if (err.code !== 'EADDRINUSE' || !portFallback) {
      stop();
      throw err.code === 'EADDRINUSE'
        ? Object.assign(new Error(`Port ${port} is already in use: the app is probably open in another window.`), { code: 'port-in-use', port })
        : err;
    }
    actualPort = await listen(0);
  }
  const url = `http://localhost:${actualPort}`;
  console.log(`Chess Helper ${VERSION} ready at ${url}`);
  console.log(`  ${analysis.name} · up to ${governor.cap} of ${governor.ncpu} threads depending on what is free · ${ANALYSIS_HASH} MB hash`);

  function stop() {
    if (stopping) return;
    stopping = true;
    analysis.quit();
    bot.quit();
    [...pool.engines].forEach(e => pool.close(e));
    stopPowerHelper();
    server.close();
  }
  return { port: actualPort, url, stop };
}

// `npm run web` (node server/server.js): opens the app in the browser
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const srv = await startServer({
      port: +process.env.PORT || 3777,
      enginePath: process.env.STOCKFISH || undefined,
      dataDir: process.env.CHESS_HELPER_DATA || undefined,
      hash: +process.env.HASH || 0,
      maxCpu: +process.env.MAX_CPU || 0,
      onFatal: err => { console.error(err.message); process.exit(1); },
    });
    const noOpen = process.argv.includes('--no-open') || process.env.CHESS_HELPER_NO_OPEN;
    if (!noOpen && process.platform === 'win32') exec(`start "" "${srv.url}"`);
    const shutdown = code => { srv.stop(); process.exit(code); };
    process.on('SIGINT', () => shutdown(0));
    process.on('SIGTERM', () => shutdown(0));
    // Any unexpected error is printed instead of closing silently
    process.on('uncaughtException', err => { console.error('Unexpected error:', err.stack || err); shutdown(1); });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
