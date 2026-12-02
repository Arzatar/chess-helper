// User settings on disk: settings.json in the data folder (the options are in public/js/settings.js).
// GET /api/settings returns what is stored; PUT replaces it with the cleaned object. The first time
// (no file yet), people who already have saved games used a Spanish-only version, so they keep
// Spanish and get the one-time tip about the new board color; a fresh install starts in English
// without the tip and with this version's "What's new" already seen (there is nothing new for
// them). The choice is written at once.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import express from 'express';
import { sanitize } from '../public/js/settings.js';
import { httpError, sendError, replaceFile } from './history.js';

/** What settings.json holds right now (cleaned), or null if it does not exist or cannot be read. */
export function readSettingsSync(file) {
  try { return sanitize(JSON.parse(readFileSync(file, 'utf8'))); } catch { return null; }
}

async function writeSettings(file, settings) {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(settings));
  await replaceFile(tmp, file);
}

/** Routes for /api/settings. gamesDir tells whether this is a fresh install; version is the app's. */
export function settingsRouter({ file, gamesDir, version = null }) {
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));
  router.get('/', async (_req, res) => {
    try {
      res.json(sanitize(JSON.parse(await readFile(file, 'utf8'))));
    } catch (err) {
      if (err.code !== 'ENOENT') console.error(`[settings] could not read ${file}: ${err.message}`);
      const used = (await readdir(gamesDir).catch(() => [])).some(f => f.endsWith('.json'));
      const settings = sanitize({ language: used ? 'es' : 'en', boardTipSeen: !used, ...(used ? {} : { seenVersion: version }) });
      if (err.code === 'ENOENT') await writeSettings(file, settings).catch(() => {});
      res.json(settings);
    }
  });
  router.put('/', async (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw httpError(400, 'invalid-data', 'the body must be a JSON object');
      const settings = sanitize(req.body);
      await writeSettings(file, settings);
      res.json(settings);
    } catch (err) {
      if (!err.status) {
        console.error(`[settings] could not save ${file}: ${err.message}`);
        err = httpError(500, 'save-failed', err.message);
      }
      sendError(res, err);
    }
  });
  return router;
}
