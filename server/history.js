// Historial de partidas: un archivo JSON por partida en la carpeta de datos de la app
// (en la app instalada: %APPDATA%\Chess Helper\partidas). Guardar es "crear o reemplazar" por id,
// así una misma partida nunca queda repetida.
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import express from 'express';

// Solo letras minúsculas, números y guiones: el id se usa como nombre de archivo
const ID = /^[a-z0-9][a-z0-9-]{5,63}$/;

// En Windows, reemplazar un archivo que otro proceso (o la lista del historial) está leyendo en
// ese instante falla con EPERM/EBUSY/EACCES; se reintenta unas veces antes de darse por vencido.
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

export function createHistory(dir) {
  const fileFor = id => {
    if (typeof id !== 'string' || !ID.test(id)) throw Object.assign(new Error('Identificador de partida inválido'), { status: 400 });
    return join(dir, `${id}.json`);
  };
  const ready = mkdir(dir, { recursive: true });

  return {
    dir,

    /** Resúmenes de todas las partidas, de la más reciente a la más antigua. */
    async list() {
      await ready;
      const files = (await readdir(dir)).filter(f => f.endsWith('.json'));
      const entries = await Promise.all(files.map(async f => {
        try {
          const g = JSON.parse(await readFile(join(dir, f), 'utf8'));
          return { id: g.id, createdAt: g.createdAt, updatedAt: g.updatedAt, ...(g.summary || {}) };
        } catch (err) {
          console.error(`[historial] se omite ${f}: ${err.message}`); // un archivo dañado no rompe la lista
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

    /** Crea o reemplaza la partida (escritura atómica: un corte a mitad no deja el archivo roto). */
    async save(game) {
      await ready;
      if (!game || !Array.isArray(game.moves) || typeof game.startFen !== 'string') {
        throw Object.assign(new Error('Partida incompleta'), { status: 400 });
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

/** Rutas REST: GET /, GET /:id, PUT /:id, DELETE /:id. */
export function historyRouter(history) {
  const router = express.Router();
  router.use(express.json({ limit: '10mb' }));
  const handle = fn => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  };
  router.get('/', handle(async (_req, res) => res.json(await history.list())));
  router.get('/:id', handle(async (req, res) => {
    const game = await history.get(req.params.id);
    if (!game) return res.status(404).json({ error: 'No existe esa partida' });
    res.json(game);
  }));
  router.put('/:id', handle(async (req, res) => {
    if (req.body?.id !== req.params.id) return res.status(400).json({ error: 'El id no coincide' });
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
 * Un objeto JSON guardado en un archivo (por ejemplo, el progreso de "Practicar"):
 * GET / lo devuelve ({} si todavía no existe) y PUT / lo reemplaza entero.
 */
export function jsonFileRouter(file) {
  const router = express.Router();
  router.use(express.json({ limit: '5mb' }));
  router.get('/', async (_req, res) => {
    try {
      res.json(JSON.parse(await readFile(file, 'utf8')));
    } catch (err) {
      if (err.code === 'ENOENT') return res.json({});
      console.error(`[datos] no se pudo leer ${file}: ${err.message}`);
      res.json({}); // un archivo dañado no impide usar la app
    }
  });
  router.put('/', async (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'Datos inválidos' });
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmp, JSON.stringify(req.body));
      await replaceFile(tmp, file);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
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
