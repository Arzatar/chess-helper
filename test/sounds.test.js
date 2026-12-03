// Move sounds (public/js/sounds.js, docs/design.md §4.3): one per move, check > capture > move,
// none while navigating, and a new sound cuts the previous one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { soundFor, createSoundPlayer, SOUNDS } from '../public/js/sounds.js';

test('one sound per move, by priority: check, then capture, then move', () => {
  assert.equal(soundFor('e4'), 'move');
  assert.equal(soundFor('Nf3'), 'move');
  assert.equal(soundFor('O-O'), 'move'); // castling uses the move sound
  assert.equal(soundFor('e8=Q'), 'move'); // and so does a promotion
  assert.equal(soundFor('exd5'), 'capture');
  assert.equal(soundFor('Qh5+'), 'check');
  assert.equal(soundFor('Bxf7+'), 'check'); // a capture with check sounds as a check
  assert.equal(soundFor('Qxf7#'), 'check');
  assert.equal(soundFor('exf8=Q+'), 'check');
});

test('no sound while navigating, or without a move', () => {
  assert.equal(soundFor('Qxf7#', { navigating: true }), null);
  assert.equal(soundFor(''), null);
  assert.equal(soundFor(undefined), null);
});

test('a new sound cuts the one still playing; the files are bundled', () => {
  const log = [];
  const makeAudio = src => ({ src, play() { log.push(`play ${src}`); return Promise.resolve(); }, pause() { log.push(`pause ${src}`); } });
  const player = createSoundPlayer({ makeAudio });
  player.play('move');
  player.play('capture');
  player.play('capture');
  player.play('nothing');
  assert.deepEqual(log, ['play /sounds/move.wav', 'pause /sounds/move.wav', 'play /sounds/capture.wav', 'play /sounds/capture.wav']);
  for (const s of SOUNDS) assert.ok(existsSync(new URL(`../public/sounds/${s}.wav`, import.meta.url)), `${s}.wav`);
});
