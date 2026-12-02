// Game history: one JSON file per game in the app's data folder
// (in the installed app: %APPDATA%\Chess Helper\games). Saving is "create or replace" by id,
// so the same game is never stored twice.
//
// Errors sent to the page are { error: '<code>', detail?: '<English detail>' }: the code is stable
// and the page shows its text from the catalogs (public/locales/<lang>/server.json).
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import express from 'express';

// Only lowercase letters, digits and hyphens: the id is used as a file name
const ID = /^[a-z0-9][a-z0-9-]{5,63}$/;

// On Windows, replacing a file that another process (or the history list) is reading at that
// moment fails with EPERM/EBUSY/EACCES; it is retried a few times before giving up.
async function replaceFile(from, to, { tries = 10, rename: doRename = rename } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await doRename(from, to);
    } catch (err) {
      if (i >= tries || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        await rm(from, { force: true });
        throw err;
      }
      await new Promise(r => setTimeout(r, 20 * i));
    }
  }
}
export { replaceFile };

/** An error with an HTTP status and a stable code for the page (see the catalogs' server.json). */
export function httpError(status, code, detail) {
  return Object.assign(new Error(detail || code), { status, code, detail });
}

/** Sends an error as { error: code, detail? }. Unexpected errors become 'internal' with their message. */
export function sendError(res, err) {
  const code = err.code && err.status ? err.code : 'internal';
  const detail = err.detail ?? (code === 'internal' ? err.message : undefined);
  res.status(err.status || 500).json(detail ? { error: code, detail } : { error: code });
}

export function createHistory(dir) {
  const fileFor = id => {
    if (typeof id !== 'string' || !ID.test(id)) throw httpError(400, 'invalid-id', `invalid game id: ${String(id).slice(0, 80)}`);
    return join(dir, `${id}.json`);
  };
  const ready = mkdir(dir, { recursive: true });

  return {
    dir,

    /** Summaries of every game, newest first. */
    async list() {
      await ready;
      const files = (await readdir(dir)).filter(f => f.endsWith('.json'));
      const entries = await Promise.all(files.map(async f => {
        try {
          const g = JSON.parse(await readFile(join(dir, f), 'utf8'));
          return { id: g.id, createdAt: g.createdAt, updatedAt: g.updatedAt, ...(g.summary || {}) };
        } catch (err) {
          console.error(`[history] skipping ${f}: ${err.message}`); // a damaged file does not break the list
          return null;
        }
      }));
      return entries.filter(e => e?.id).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },

    async get(id) {
      await ready;
      try {
        return JSON.parse(await readFile(fileFor(id), 'utf8'));
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },

    /** Creates or replaces the game (atomic write: a power cut halfway does not leave a broken file). */
    async save(game) {
      await ready;
      if (!game || !Array.isArray(game.moves) || typeof game.startFen !== 'string') {
        throw httpError(400, 'incomplete-game', 'the game has no moves array or start position');
      }
      const file = fileFor(game.id);
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmp, JSON.stringify(game));
      await replaceFile(tmp, file);
    },

    async remove(id) {
      await ready;
      await rm(fileFor(id), { force: true });
    },
  };
}

/** REST routes: GET /, GET /:id, PUT /:id, DELETE /:id. */
export function historyRouter(history) {
  const router = express.Router();
  router.use(express.json({ limit: '10mb' }));
  const handle = fn => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      sendError(res, err);
    }
  };
  router.get('/', handle(async (_req, res) => res.json(await history.list())));
  router.get('/:id', handle(async (req, res) => {
    const game = await history.get(req.params.id);
    if (!game) throw httpError(404, 'not-found', `no game with id ${req.params.id}`);
    res.json(game);
  }));
  router.put('/:id', handle(async (req, res) => {
    if (req.body?.id !== req.params.id) throw httpError(400, 'id-mismatch', 'the id in the URL and the id in the body differ');
    await history.save(req.body);
    res.json({ ok: true });
  }));
  router.delete('/:id', handle(async (req, res) => {
    await history.remove(req.params.id);
    res.json({ ok: true });
  }));
  return router;
}

/**
 * A JSON object stored in a file (for example, the Practice progress or the settings):
 * GET / returns it ({} if it does not exist yet) and PUT / replaces it whole.
 */
export function jsonFileRouter(file) {
  const router = express.Router();
  router.use(express.json({ limit: '5mb' }));
  router.get('/', async (_req, res) => {
    try {
      res.json(JSON.parse(await readFile(file, 'utf8')));
    } catch (err) {
      if (err.code === 'ENOENT') return res.json({});
      console.error(`[data] could not read ${file}: ${err.message}`);
      res.json({}); // a damaged file does not stop the app from working
    }
  });
  router.put('/', async (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw httpError(400, 'invalid-data', 'the body must be a JSON object');
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmp, JSON.stringify(req.body));
      await replaceFile(tmp, file);
      res.json({ ok: true });
    } catch (err) {
      if (!err.status) {
        console.error(`[data] could not save ${file}: ${err.message}`);
        err = httpError(500, 'save-failed', err.message);
      }
      sendError(res, err);
    }
  });
  return router;
}

/**
 * Data folder layout migration (1.9.0): the games folder was `partidas` and the practice progress
 * file `practica.json`; they become `games` and `practice.json`. Renames once if the new name
 * doesn't exist yet; if the rename fails (or both exist), keeps using what is there.
 * Returns the paths to use: { gamesDir, practiceFile }.
 */
export async function migrateDataDir(dataDir, { log = () => {}, rename: doRename = rename } = {}) {
  const exists = async p => { try { await readdir(p); return true; } catch (err) { return err.code === 'ENOTDIR'; } };
  const fileExists = p => readFile(p).then(() => true, () => false);
  const move = async (from, to, isDir) => {
    const hasNew = isDir ? await exists(to) : await fileExists(to);
    const hasOld = isDir ? await exists(from) : await fileExists(from);
    if (hasNew || !hasOld) return to; // already migrated, or a fresh install
    try {
      await doRename(from, to);
      log(`[data] renamed ${from} -> ${to}`);
      return to;
    } catch (err) {
      log(`[data] could not rename ${from} -> ${to} (${err.code || err.message}); still using the old name`);
      return from;
    }
  };
  return {
    gamesDir: await move(join(dataDir, 'partidas'), join(dataDir, 'games'), true),
    practiceFile: await move(join(dataDir, 'practica.json'), join(dataDir, 'practice.json'), false),
  };
}
