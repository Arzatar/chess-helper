// User settings (public/js/settings.js and server/settings.js): values, defaults, saving and
// "Reset", carrying over the old processor limit from the browser storage, and the first start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import {
  OPTIONS, resolve, change, reset, resetAll, sanitize, isDefault, carryOver, parseValue, themeFor, motionReduced,
} from '../public/js/settings.js';
import { settingsRouter, readSettingsSync } from '../server/settings.js';

test('defaults: dark theme, blue board, normal analysis, 75% of the processor, sounds off, letters', () => {
  const s = resolve({});
  assert.equal(s.theme, 'dark');
  assert.equal(s.board, 'blue');
  assert.equal(s.analysisDepth, 20);
  assert.equal(s.multipv, 3);
  assert.equal(s.liveDepth, 30);
  assert.equal(s.engineArrows, false);
  assert.equal(s.maxCpu, 0.75);
  assert.equal(s.reduceMotion, 'system');
  assert.equal(s.singleKeys, true);
  assert.equal(s.sounds, false);
  assert.equal(s.notation, 'letters');
  assert.equal(s.lastView, 'game');
  for (const [key, o] of Object.entries(OPTIONS)) assert.ok(o.values.includes(o.default), `${key}: the default is allowed`);
});

test('invalid or unknown values are dropped', () => {
  assert.deepEqual(sanitize({ theme: 'purple', board: 'green', maxCpu: 1, extra: 1, multipv: '3' }), { board: 'green' });
  assert.equal(resolve({ theme: 'purple' }).theme, 'dark');
  assert.deepEqual(sanitize(null), {});
  assert.deepEqual(sanitize([1, 2]), {});
  assert.deepEqual(change({}, 'board', 'red'), {}, 'an invalid change is ignored');
});

test('values from form controls get the right type', () => {
  assert.equal(parseValue('multipv', '5'), 5);
  assert.equal(parseValue('maxCpu', '0.9'), 0.9);
  assert.equal(parseValue('engineArrows', 'true'), true);
  assert.equal(parseValue('engineArrows', 'false'), false);
  assert.equal(parseValue('theme', 'light'), 'light');
});

test('change and reset: each option goes back to its default', () => {
  let s = change({ language: 'es' }, 'board', 'brown');
  s = change(s, 'theme', 'light');
  assert.deepEqual(s, { language: 'es', board: 'brown', theme: 'light' });
  assert.equal(isDefault(s, 'board'), false);
  s = reset(s, 'board');
  assert.deepEqual(s, { language: 'es', theme: 'light' });
  assert.equal(isDefault(s, 'board'), true);
  assert.deepEqual(reset(s, 'language'), { language: 'en', theme: 'light' }, 'the language stays written down');
  const all = resetAll({ language: 'es', theme: 'light', maxCpu: 0.5, lastView: 'practice', boardTipSeen: true });
  assert.deepEqual(all, { language: 'es', lastView: 'practice', boardTipSeen: true }, 'reset all keeps the language and the app state');
});

test('the old processor limit in the browser storage is carried over once', () => {
  const storage = value => {
    const data = new Map(value == null ? [] : [['maxCpu', value]]);
    return { getItem: k => data.get(k) ?? null, removeItem: k => data.delete(k), data };
  };
  const st = storage('0.5');
  const first = carryOver({ language: 'es' }, st);
  assert.deepEqual(first, { stored: { language: 'es', maxCpu: 0.5 }, changed: true });
  assert.equal(st.data.has('maxCpu'), false, 'removed from the browser storage');
  assert.deepEqual(carryOver(first.stored, st), { stored: first.stored, changed: false }, 'nothing left to carry');
  // A value already chosen in Settings wins, and a value that is not an option is dropped
  const chosen = storage('0.9');
  assert.deepEqual(carryOver({ maxCpu: 0.75 }, chosen).stored, { maxCpu: 0.75 });
  assert.equal(chosen.data.has('maxCpu'), false);
  assert.deepEqual(carryOver({}, storage('0.33')), { stored: {}, changed: false });
  assert.deepEqual(carryOver({}, null), { stored: {}, changed: false });
});

test('theme and motion follow Windows only when asked to', () => {
  assert.equal(themeFor('dark', false), 'dark');
  assert.equal(themeFor('light', true), 'light');
  assert.equal(themeFor('system', true), 'dark');
  assert.equal(themeFor('system', false), 'light');
  assert.equal(motionReduced('system', true), true);
  assert.equal(motionReduced('system', false), false);
  assert.equal(motionReduced('on', false), true);
  assert.equal(motionReduced('off', true), false);
});

test('server: first start, saving, reset and reading back', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chess-helper-settings-'));
  const gamesDir = join(root, 'games');
  const file = join(root, 'settings.json');
  const app = express();
  app.use('/api/settings', settingsRouter({ file, gamesDir, version: '1.14.0' }));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}/api/settings`;
  const put = body => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    // Fresh install: English, no tip about the board (it was never brown for them) and no "What's
    // new" for the version they just installed
    const fresh = { language: 'en', boardTipSeen: true, seenVersion: '1.14.0' };
    assert.deepEqual(await (await fetch(url)).json(), fresh);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), fresh, 'written at once');

    const saved = await put({ language: 'en', board: 'green', maxCpu: 0.9, junk: true, theme: 'nope' });
    assert.deepEqual(await saved.json(), { language: 'en', board: 'green', maxCpu: 0.9 }, 'only valid values are kept');
    assert.deepEqual(await (await fetch(url)).json(), { language: 'en', board: 'green', maxCpu: 0.9 });
    assert.equal(readSettingsSync(file).maxCpu, 0.9, 'the server and the desktop app read it at start');

    await put(reset({ language: 'en', board: 'green', maxCpu: 0.9 }, 'board'));
    assert.equal(resolve(await (await fetch(url)).json()).board, 'blue', 'after Reset the board is blue again');
    assert.equal((await put([1])).status, 400);
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('server: someone who used an older version keeps Spanish and gets the board tip and "What is new"', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chess-helper-settings-'));
  const gamesDir = join(root, 'games');
  await mkdir(gamesDir);
  await writeFile(join(gamesDir, 'old-game-1.json'), '{}');
  const app = express();
  app.use('/api/settings', settingsRouter({ file: join(root, 'settings.json'), gamesDir, version: '1.14.0' }));
  const server = app.listen(0);
  try {
    const s = await (await fetch(`http://127.0.0.1:${server.address().port}/api/settings`)).json();
    assert.deepEqual(s, { language: 'es', boardTipSeen: false }, 'and no version seen yet, so "What is new" appears');
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});
