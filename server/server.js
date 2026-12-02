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
const ENGINE_MB = 260; // memoria medida de cada motor extra de revisión (red neuronal + hash pequeño)

/**
 * Arranca el servidor local (interfaz + motores). Lo usan la app de escritorio y `npm run web`.
 * opts: { port, enginePath, dataDir, hash, maxCpu, portFallback, onFatal }
 *   dataDir: carpeta donde se guardan los datos de la app (el historial va en dataDir/partidas)
 *   portFallback: si el puerto está ocupado, usa uno libre cualquiera (app de escritorio)
 *   onFatal(mensaje): se llama si un motor principal se cae; quien arrancó decide qué hacer
 * Devuelve { port, url, stop() }.
 */
export async function startServer({
  port = 3777,
  enginePath = join(root, 'engine', 'stockfish.exe'),
  dataDir = join(root, 'datos'),
  hash = 0,
  maxCpu = 0,
  portFallback = false,
  onFatal = msg => console.error(msg),
} = {}) {
  const ENGINE_PATH = enginePath;
  let stopping = false;

  const ANALYSIS_HASH = hash || pickHashMB(); // MB, según la RAM libre al arrancar
  if (!existsSync(ENGINE_PATH)) throw new Error(`No se encontró Stockfish en ${ENGINE_PATH}. Ejecuta primero: npm run setup`);

  const analysis = new Engine(ENGINE_PATH, { Threads: 1, Hash: ANALYSIS_HASH });
  const bot = new Engine(ENGINE_PATH, { Threads: 1, Hash: 128 });
  await Promise.all([analysis.start(), bot.start()]);
  for (const e of [analysis, bot]) e.on('exit', code => { if (!stopping) onFatal(`Stockfish se cerró inesperadamente (código ${code}).`); });

  // Para revisar partidas completas conviene varios motores de 1 hilo, cada uno con una posición
  // distinta: en búsquedas cortas escala mucho mejor que un solo motor con todos los hilos.
  // La cantidad de motores se ajusta en vivo según la CPU y RAM disponibles.
  class ReviewPool {
    constructor() {
      this.engines = [];
      this.busy = new Set();
      this.idleTimer = null;
      this.closedThreadMs = 0; // CPU usada por motores ya cerrados
    }

    /** Cuántos motores pueden trabajar ahora según CPU libre y RAM libre (como mucho la mitad de la sobrante). */
    limit() {
      const byMem = this.engines.length + Math.floor(((governor.freeMB - MEM_RESERVE_MB) * 0.5) / ENGINE_MB);
      return Math.max(1, Math.min(governor.threads, byMem));
    }

    spawn() {
      // "Por debajo de lo normal" y no "inactivo": en Windows 11 la prioridad inactiva activa el modo de
      // eficiencia (núcleos lentos y frecuencia baja) aunque la CPU esté libre
      const e = new Engine(ENGINE_PATH, { Threads: 1, Hash: 16 }, { priority: PRIORITY.belowNormal });
      e.ready = e.start();
      e.on('exit', () => this.close(e));
      this.engines.push(e);
      return e;
    }

    close(e) {
      if (!this.engines.includes(e)) return;
      this.closedThreadMs += e.busyThreadMs; // para que la medición de CPU propia no retroceda
      this.engines = this.engines.filter(x => x !== e);
      this.busy.delete(e);
      e.quit();
    }

    retire(e) {
      this.close(e);
    }

    /** Evalúa todas las posiciones; isValid() dice si la revisión sigue vigente. */
    run(fens, depth, isValid, onResult) {
      clearTimeout(this.idleTimer);
      return new Promise(resolve => {
        let next = 0;
        const worker = async e => {
          this.busy.add(e);
          try {
            await e.ready;
            while (next < fens.length && isValid()) {
              // Si el PC se ocupó (por ejemplo, abriste un juego), este motor se retira
              if (this.busy.size > this.limit()) { this.retire(e); break; }
              const i = next++;
              // 2 líneas: la segunda mejor sirve para detectar "jugadas únicas" (Genial)
              const r = await e.search({ fen: fens[i], go: `depth ${depth}`, multipv: 2 });
              if (!r || !isValid()) break;
              onResult(i, r);
            }
          } finally {
            this.busy.delete(e);
            if (!this.busy.size) { clearInterval(timer); this.release(); resolve(); }
          }
        };
        // Si se liberan recursos durante la revisión, suma motores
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

    // Cierra los motores tras un rato sin uso para liberar memoria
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

  const UA = { 'User-Agent': 'chess-helper (analizador local)' };

  app.get('/api/chesscom/:user', async (req, res) => {
    try {
      const user = encodeURIComponent(req.params.user.trim().toLowerCase());
      const r = await fetch(`https://api.chess.com/pub/player/${user}/games/archives`, { headers: UA });
      if (r.status === 404) return res.status(404).json({ error: 'Usuario no encontrado en chess.com' });
      if (!r.ok) throw new Error(`chess.com respondió ${r.status}`);
      const { archives } = await r.json();
      const games = [];
      // Revisa los meses más recientes hasta juntar suficientes partidas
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
      res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/lichess/:user', async (req, res) => {
    try {
      const user = encodeURIComponent(req.params.user.trim());
      const r = await fetch(`https://lichess.org/api/games/user/${user}?max=40&pgnInJson=true&opening=true&clocks=true`, {
        headers: { ...UA, Accept: 'application/x-ndjson' },
      });
      if (r.status === 404) return res.status(404).json({ error: 'Usuario no encontrado en Lichess' });
      if (!r.ok) throw new Error(`Lichess respondió ${r.status}`);
      const text = await r.text();
      const games = text.split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(g => g.variant === 'standard');
      const result = (g, color) => (g.winner ? (g.winner === color ? 'win' : g.status) : 'draw');
      res.json(games.map(g => ({
        source: 'lichess',
        url: `https://lichess.org/${g.id}`,
        pgn: g.pgn,
        speed: g.speed,
        date: g.createdAt,
        white: { name: g.players.white.user?.name || 'Anónimo', rating: g.players.white.rating, result: result(g, 'white') },
        black: { name: g.players.black.user?.name || 'Anónimo', rating: g.players.black.rating, result: result(g, 'black') },
      })));
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  // ws reenvía aquí los errores del servidor HTTP (por ejemplo, puerto ocupado). Sin este manejador
  // el reenvío lanza una excepción que impide probar otro puerto y la app queda colgada sin ventana.
  wss.on('error', err => console.error(`[ws] ${err.message}`));

  let reviewToken = 0;
  let live = null; // análisis en vivo en curso: { msg, send }

  // Lanza (o relanza) el análisis en vivo con los hilos disponibles en este momento.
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
    // Si cambian mucho los recursos a mitad de un análisis largo, lo relanza con otro número de
    // hilos (la tabla hash conserva lo calculado, así que no se pierde el avance).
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
            // Análisis en vivo de una posición; manda cada línea "info" a medida que llega.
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
            // Revisión de partida completa: reparte las posiciones entre los motores del pool.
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
        send({ type: 'error', id: msg.id, error: err.message });
      }
    });

    ws.on('close', () => { reviewToken++; live = null; analysis.stop(); pool.stop(); });
  });

  // Elige la jugada del bot según su nivel.
  async function botMove({ fen, elo }) {
    if (elo === 'max') {
      const r = await bot.search({ fen, go: 'movetime 2000', options: { Threads: Math.min(4, governor.threads), UCI_LimitStrength: false, 'Skill Level': 20 } });
      return { move: r.bestmove };
    }
    if (elo >= eloOpt.min) {
      // Rango soportado por Stockfish: limitación de fuerza oficial calibrada por Elo
      const r = await bot.search({
        fen, go: 'movetime 800',
        options: { Threads: 1, 'Skill Level': 20, UCI_LimitStrength: true, UCI_Elo: Math.min(elo, eloOpt.max) },
      });
      return { move: r.bestmove };
    }
    // Por debajo del mínimo de Stockfish: búsqueda poco profunda con varias candidatas y
    // elección aleatoria ponderada (cuanto menor el Elo, más se equivoca).
    const t = Math.max(0, Math.min(1, (elo - 400) / (eloOpt.min - 400))); // 0 = 400, 1 = mínimo SF
    const depth = Math.round(1 + t * 5);
    const temperature = 260 - t * 190; // en centipeones
    const r = await bot.search({
      fen, go: `depth ${depth}`, multipv: elo <= 600 ? 12 : 8,
      options: { Threads: 1, UCI_LimitStrength: false, 'Skill Level': 20 },
    });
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
        ? new Error(`El puerto ${port} ya está en uso: probablemente la app ya está abierta en otra ventana.`)
        : err;
    }
    actualPort = await listen(0);
  }
  const url = `http://localhost:${actualPort}`;
  console.log(`Chess Helper ${VERSION} listo en ${url}`);
  console.log(`  ${analysis.name} · hasta ${governor.cap} de ${governor.ncpu} hilos según lo que esté libre · ${ANALYSIS_HASH} MB de hash`);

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

// `npm run web` (node server/server.js): abre la app en el navegador
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const srv = await startServer({
      port: +process.env.PORT || 3777,
      enginePath: process.env.STOCKFISH || undefined,
      dataDir: process.env.CHESS_HELPER_DATA || undefined,
      hash: +process.env.HASH || 0,
      maxCpu: +process.env.MAX_CPU || 0,
      onFatal: msg => { console.error(msg); process.exit(1); },
    });
    const noOpen = process.argv.includes('--no-open') || process.env.CHESS_HELPER_NO_OPEN;
    if (!noOpen && process.platform === 'win32') exec(`start "" "${srv.url}"`);
    const shutdown = code => { srv.stop(); process.exit(code); };
    process.on('SIGINT', () => shutdown(0));
    process.on('SIGTERM', () => shutdown(0));
    // Cualquier error no previsto queda impreso en vez de cerrar en silencio
    process.on('uncaughtException', err => { console.error('Error inesperado:', err.stack || err); shutdown(1); });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
