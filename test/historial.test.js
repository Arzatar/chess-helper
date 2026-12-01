// Historial de partidas (server/historial.js) y su API REST, en una carpeta temporal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { createHistory, historyRouter, replaceFile } from '../server/historial.js';
import {
  createGame, addMove, setSide, recordAnalysis, pendingAnalysis, withSummary, parseGame, botSide, HUMAN,
} from '../public/js/partida.js';

const tempHistory = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chess-helper-historial-'));
  return { history: createHistory(dir), dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
};
const saved = g => withSummary(g);

test('guardar dos veces la misma partida deja una sola', async () => {
  const { history, dir, cleanup } = await tempHistory();
  try {
    let g = createGame();
    await history.save(saved(g));
    g = addMove(g, 'e2e4', { now: g.updatedAt + 1 });
    await history.save(saved(g));
    const list = await history.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].moves, 1);
    assert.equal((await readdir(dir)).length, 1, 'sin archivos temporales sueltos');
  } finally { await cleanup(); }
});

test('la lista va de la más reciente a la más antigua y se puede borrar', async () => {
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

test('un archivo dañado no rompe la lista', async () => {
  const { history, dir, cleanup } = await tempHistory();
  const original = console.error;
  console.error = () => {};
  try {
    await history.save(saved(createGame({ id: 'buena1-x' })));
    await writeFile(join(dir, 'rota99-y.json'), '{ esto no es json');
    assert.deepEqual((await history.list()).map(e => e.id), ['buena1-x']);
  } finally { console.error = original; await cleanup(); }
});

test('identificadores que podrían salirse de la carpeta se rechazan', async () => {
  const { history, cleanup } = await tempHistory();
  try {
    for (const id of ['../afuera', 'AB', 'con espacio', 'x/../../y']) {
      await assert.rejects(history.save({ ...createGame(), id }), /inválido/, id);
      await assert.rejects(history.get(id), /inválido/, id);
    }
  } finally { await cleanup(); }
});

// El caso que pidió el usuario: empezar con un bot, cambiarlo a mitad, seguir jugando y analizar
// varias veces; en el historial debe quedar UNA partida con todo.
test('flujo completo: cambio de bot y análisis repetidos sin duplicar la partida', async () => {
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
    assert.equal(list.length, 1, 'una sola partida en el historial');
    assert.equal(pending, 2, 'el segundo análisis solo procesó las jugadas nuevas');
    const back = parseGame(await history.get(g.id));
    assert.equal(back.moves.length, 6);
    assert.equal(back.sides.b.bot.name, 'Clara');
    assert.deepEqual(back.sideChanges.map(c => [c.ply, c.side.bot.name]), [[4, 'Clara']]);
    assert.equal(Object.keys(back.analysis.positions).length, 7);
  } finally { await cleanup(); }
});

test('API REST: listar, leer, guardar y borrar', async () => {
  const { history, cleanup } = await tempHistory();
  const app = express();
  app.use('/api/partidas', historyRouter(history));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/partidas`;
  try {
    const g = saved(addMove(createGame(), 'e2e4'));
    const put = await fetch(`${base}/${g.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(g) });
    assert.equal(put.status, 200);
    const list = await (await fetch(base)).json();
    assert.equal(list.length, 1);
    assert.equal(list[0].title, 'Tú vs Tú');
    assert.deepEqual(await (await fetch(`${base}/${g.id}`)).json(), g);
    const mismatch = await fetch(`${base}/otro-id-1`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(g) });
    assert.equal(mismatch.status, 400);
    assert.equal((await fetch(`${base}/no-existe-1`)).status, 404);
    assert.equal((await fetch(`${base}/${g.id}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual(await (await fetch(base)).json(), []);
  } finally {
    server.close();
    await cleanup();
  }
});

test('si Windows bloquea el archivo un momento al guardar, se reintenta', async () => {
  const { dir, cleanup } = await tempHistory();
  try {
    const from = join(dir, 'a.tmp'), to = join(dir, 'a.json');
    await writeFile(from, '{}');
    let calls = 0;
    const flaky = async () => { if (++calls < 3) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
    await replaceFile(from, to, { rename: flaky });
    assert.equal(calls, 3);
    // Si sigue bloqueado, falla sin dejar el temporal suelto
    const stuck = async () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
    await assert.rejects(replaceFile(from, to, { rename: stuck, tries: 2 }), /EPERM/);
    assert.deepEqual(await readdir(dir), []);
  } finally { await cleanup(); }
});
