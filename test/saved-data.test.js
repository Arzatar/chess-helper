// Data saved by older versions keeps working: version 1 game files (Spanish end reasons) and the
// old folder/file names of the data folder (`partidas` -> games, `practica.json` -> practice.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { parseGame, VERSION, endReason, legacyReason } from '../public/js/game.js';
import { migrateDataDir, createHistory } from '../server/history.js';

const tempDir = () => mkdtemp(join(tmpdir(), 'chess-helper-saved-'));

// A game file as written by 1.8.x
const v1Game = (reason, id = 'mx1abcde-12345678') => ({
  version: 1, id, createdAt: 1, updatedAt: 2, source: 'bot', title: null,
  startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  moves: [{ san: 'f3', uci: 'f2f3' }, { san: 'e5', uci: 'e7e5' }, { san: 'g4', uci: 'g2g4' }, { san: 'Qh4#', uci: 'd8h4' }],
  headers: {}, sides: { w: { type: 'human' }, b: { type: 'bot', bot: { name: 'Bruno', elo: 1000, avatar: '🐻' } } },
  sideChanges: [], result: { result: '0-1', reason }, analysis: { positions: {} }, summary: null,
});

test('version 1 games load, and their Spanish end reasons become codes', () => {
  for (const [text, code] of [['Jaque mate', 'checkmate'], ['Te rendiste', 'resigned'], ['Tablas por rey ahogado', 'stalemate'],
    ['Tablas por material insuficiente', 'insufficient-material'], ['Tablas por triple repetición', 'repetition'], ['Tablas', 'draw'],
    ['Jaque mate — ganan las negras', 'checkmate']]) {
    const g = parseGame(v1Game(text));
    assert.equal(g.result.reason, code, text);
    assert.equal(g.version, VERSION);
  }
  assert.equal(legacyReason('algo que no conocemos'), 'algo que no conocemos'); // shown as it is
  assert.equal(legacyReason(''), null);
  assert.throws(() => parseGame({ ...v1Game('Tablas'), version: 99 }));
});

test('end reason codes from a position', () => {
  const at = fen => endReason(new Chess(fen));
  assert.equal(at('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'), 'checkmate');
  assert.equal(at('k7/2Q5/1K6/8/8/8/8/8 b - - 0 1'), 'stalemate');
  assert.equal(at('k7/8/1K6/8/8/8/8/8 w - - 0 1'), 'insufficient-material');
  assert.equal(at('k7/8/1K6/8/8/8/8/1Q6 w - - 0 1'), null);
});

test('the data folder is migrated to the English names, keeping the games', async () => {
  const dir = await tempDir();
  try {
    await mkdir(join(dir, 'partidas'));
    await writeFile(join(dir, 'partidas', 'mx1abcde-12345678.json'), JSON.stringify(v1Game('Te rendiste')));
    await writeFile(join(dir, 'practica.json'), JSON.stringify({ exercises: { 'a:1': { tries: 1, streak: 1, last: 5 } } }));
    const logs = [];
    const paths = await migrateDataDir(dir, { log: m => logs.push(m) });
    assert.equal(paths.gamesDir, join(dir, 'games'));
    assert.equal(paths.practiceFile, join(dir, 'practice.json'));
    assert.deepEqual((await readdir(dir)).sort(), ['games', 'practice.json']);
    assert.equal(logs.length, 2);
    // The migrated game opens as before
    const list = await createHistory(paths.gamesDir).list();
    assert.equal(list.length, 1);
    const g = parseGame(await createHistory(paths.gamesDir).get('mx1abcde-12345678'));
    assert.equal(g.result.reason, 'resigned');
    assert.equal(JSON.parse(await readFile(paths.practiceFile, 'utf8')).exercises['a:1'].streak, 1);
    // A second start changes nothing
    assert.deepEqual(await migrateDataDir(dir), paths);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('if the rename fails, the old names keep working; a fresh install uses the new ones', async () => {
  const dir = await tempDir();
  try {
    await mkdir(join(dir, 'partidas'));
    await writeFile(join(dir, 'practica.json'), '{}');
    const failing = async () => { throw Object.assign(new Error('busy'), { code: 'EPERM' }); };
    const paths = await migrateDataDir(dir, { rename: failing });
    assert.equal(paths.gamesDir, join(dir, 'partidas'));
    assert.equal(paths.practiceFile, join(dir, 'practica.json'));
  } finally { await rm(dir, { recursive: true, force: true }); }
  const fresh = await tempDir();
  try {
    assert.deepEqual(await migrateDataDir(fresh), { gamesDir: join(fresh, 'games'), practiceFile: join(fresh, 'practice.json') });
  } finally { await rm(fresh, { recursive: true, force: true }); }
});
