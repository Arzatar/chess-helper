// Game history (server/history.js) and its REST API, in a temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { createHistory, historyRouter, replaceFile } from '../server/history.js';
import {
  createGame, addMove, setSide, recordAnalysis, pendingAnalysis, withSummary, parseGame, botSide, HUMAN,
} from '../public/js/game.js';

// A data folder of its own: games in <root>/games, the trash in <root>/trash. `clock` is the
// simulated time ({ now }), for the 30 days of the trash.
const tempHistory = async (clock = null) => {
  const root = await mkdtemp(join(tmpdir(), 'chess-helper-history-'));
  const dir = join(root, 'games');
  const history = createHistory(dir, clock ? { now: () => clock.now } : {});
  return { history, dir, root, cleanup: () => rm(root, { recursive: true, force: true }) };
};
const saved = g => withSummary(g);

test('saving the same game twice keeps a single one', async () => {
  const { history, dir, cleanup } = await tempHistory();
  try {
    let g = createGame();
    await history.save(saved(g));
    g = addMove(g, 'e2e4', { now: g.updatedAt + 1 });
    await history.save(saved(g));
    const list = await history.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].moves, 1);
    assert.equal((await readdir(dir)).length, 1, 'no stray temporary files');
  } finally { await cleanup(); }
});

test('the list goes from newest to oldest and games can be deleted', async () => {
  const { history, cleanup } = await tempHistory();
  try {
    const a = createGame({ now: 1000, id: 'aaaaaa-1' });
    const b = createGame({ now: 3000, id: 'bbbbbb-2' });
    const c = createGame({ now: 2000, id: 'cccccc-3' });
    for (const g of [a, b, c]) await history.save(saved(g));
    assert.deepEqual((await history.list()).map(e => e.id), ['bbbbbb-2', 'cccccc-3', 'aaaaaa-1']);
    await history.remove('cccccc-3');
    assert.deepEqual((await history.list()).map(e => e.id), ['bbbbbb-2', 'aaaaaa-1']);
    assert.equal(await history.get('cccccc-3'), null);
  } finally { await cleanup(); }
});

test('a damaged file does not break the list', async () => {
  const { history, dir, cleanup } = await tempHistory();
  const original = console.error;
  console.error = () => {};
  try {
    await history.save(saved(createGame({ id: 'good01-x' })));
    await writeFile(join(dir, 'broken-y.json'), '{ this is not json');
    assert.deepEqual((await history.list()).map(e => e.id), ['good01-x']);
  } finally { console.error = original; await cleanup(); }
});

test('ids that could escape the folder are rejected', async () => {
  const { history, cleanup } = await tempHistory();
  try {
    const invalidId = err => err.code === 'invalid-id' && err.status === 400;
    for (const id of ['../outside', 'AB', 'with space', 'x/../../y']) {
      await assert.rejects(history.save({ ...createGame(), id }), invalidId, id);
      await assert.rejects(history.get(id), invalidId, id);
    }
  } finally { await cleanup(); }
});

// The case the user asked for: start against a bot, change it halfway, keep playing and analyze
// several times; the history must hold ONE game with everything.
test('full flow: changing the bot and analyzing again does not duplicate the game', async () => {
  const { history, cleanup } = await tempHistory();
  try {
    const bruno = botSide({ name: 'Bruno', elo: 1000 });
    const clara = botSide({ name: 'Clara', elo: 1350 });
    let g = createGame({ sides: { w: HUMAN, b: bruno }, source: 'bot' });
    const autosave = async () => history.save(saved(g));
    const analyze = () => {
      g = recordAnalysis(g, pendingAnalysis(g, 18).map(({ fen }) => ({ fen, result: { score: { cp: 10 } } })), 18);
    };

    for (const u of ['e2e4', 'e7e5', 'g1f3', 'b8c6']) { g = addMove(g, u); await autosave(); }
    analyze(); await autosave();
    g = setSide(g, 'b', clara); await autosave();
    for (const u of ['f1b5', 'a7a6']) { g = addMove(g, u); await autosave(); }
    const pending = pendingAnalysis(g, 18).length;
    analyze(); await autosave();

    const list = await history.list();
    assert.equal(list.length, 1, 'a single game in the history');
    assert.equal(pending, 2, 'the second analysis only processed the new moves');
    const back = parseGame(await history.get(g.id));
    assert.equal(back.moves.length, 6);
    assert.equal(back.sides.b.bot.name, 'Clara');
    assert.deepEqual(back.sideChanges.map(c => [c.ply, c.side.bot.name]), [[4, 'Clara']]);
    assert.equal(Object.keys(back.analysis.positions).length, 7);
  } finally { await cleanup(); }
});

test('REST API: list, read, save and delete; errors are codes', async () => {
  const { history, cleanup } = await tempHistory();
  const app = express();
  app.use('/api/games', historyRouter(history));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/games`;
  try {
    const g = saved(addMove(createGame(), 'e2e4'));
    const put = await fetch(`${base}/${g.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(g) });
    assert.equal(put.status, 200);
    const list = await (await fetch(base)).json();
    assert.equal(list.length, 1);
    assert.equal(list[0].title, g.summary.title, 'the list shows the saved summary');
    assert.deepEqual(await (await fetch(`${base}/${g.id}`)).json(), g);
    const put2 = (id, body) => fetch(`${base}/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const mismatch = await put2('other-id-1', g);
    assert.equal(mismatch.status, 400);
    assert.equal((await mismatch.json()).error, 'id-mismatch');
    const missing = await fetch(`${base}/no-such-game-1`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, 'not-found');
    const badId = await fetch(`${base}/BAD`);
    assert.equal(badId.status, 400);
    assert.equal((await badId.json()).error, 'invalid-id');
    const incomplete = await put2('half-game-1', { id: 'half-game-1' });
    assert.equal(incomplete.status, 400);
    assert.equal((await incomplete.json()).error, 'incomplete-game');
    assert.equal((await fetch(`${base}/${g.id}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual(await (await fetch(base)).json(), []);
    // Undo: the deleted game comes back from the trash
    assert.equal((await fetch(`${base}/${g.id}/restore`, { method: 'POST' })).status, 200);
    assert.deepEqual(await (await fetch(`${base}/${g.id}`)).json(), g);
    const again = await fetch(`${base}/${g.id}/restore`, { method: 'POST' });
    assert.equal(again.status, 404, 'nothing to restore twice');
    assert.equal((await again.json()).error, 'not-found');
  } finally {
    server.close();
    await cleanup();
  }
});

test('if Windows locks the file for a moment while saving, it retries', async () => {
  const { history, dir, cleanup } = await tempHistory();
  await history.list(); // the games folder exists
  try {
    const from = join(dir, 'a.tmp'), to = join(dir, 'a.json');
    await writeFile(from, '{}');
    let calls = 0;
    const flaky = async () => { if (++calls < 3) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
    await replaceFile(from, to, { rename: flaky });
    assert.equal(calls, 3);
    // If it stays locked, it fails without leaving the temporary file behind
    const stuck = async () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
    await assert.rejects(replaceFile(from, to, { rename: stuck, tries: 2 }), /EPERM/);
    assert.deepEqual(await readdir(dir), []);
  } finally { await cleanup(); }
});

test('deleting moves the game to the trash, and Undo brings it back unchanged', async () => {
  const clock = { now: 1_000_000 };
  const { history, root, cleanup } = await tempHistory(clock);
  try {
    const g = saved(addMove(createGame({ id: 'trashme-1' }), 'e2e4'));
    await history.save(g);
    await history.remove(g.id);
    assert.equal(await history.get(g.id), null, 'gone from the history');
    assert.deepEqual((await history.list()).map(e => e.id), []);
    assert.deepEqual(await readdir(join(root, 'trash')), ['trashme-1.json'], 'kept in the trash folder');
    assert.deepEqual(await history.trash(), [{ id: g.id, deletedAt: clock.now }]);
    assert.equal(await history.restore(g.id), true);
    assert.deepEqual(await history.get(g.id), g, 'the same game, without the deletion mark');
    assert.deepEqual(await history.trash(), []);
    assert.equal(await history.restore(g.id), false, 'it is not in the trash any more');
    await history.remove('never-saved-1'); // deleting what does not exist is not an error
  } finally { await cleanup(); }
});

test('the trash is emptied after 30 days (simulated clock)', async () => {
  const DAY = 24 * 60 * 60 * 1000;
  const clock = { now: Date.UTC(2026, 0, 1) };
  const { history, cleanup } = await tempHistory(clock);
  try {
    for (const id of ['oldgame-1', 'newgame-2']) await history.save(saved(createGame({ id })));
    await history.remove('oldgame-1');
    clock.now += 20 * DAY;
    await history.remove('newgame-2');
    clock.now += 10 * DAY; // the first one: exactly 30 days, still there
    assert.deepEqual(await history.purgeTrash(), []);
    clock.now += 1;
    assert.deepEqual(await history.purgeTrash(), ['oldgame-1'], 'more than 30 days: removed for good');
    assert.equal(await history.restore('oldgame-1'), false);
    clock.now += 20 * DAY;
    await history.list(); // the list empties the trash by itself from time to time
    assert.deepEqual(await history.trash(), []);
    assert.deepEqual((await history.list()).map(e => e.id), []);
  } finally { await cleanup(); }
});
