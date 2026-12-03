// Move sounds (public/js/sounds.js, docs/design.md §4.3): one per move, check > capture > move,
// none while navigating, and a new sound cuts the previous one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { soundFor, createSoundPlayer, SOUNDS, MAX_VOLUME } from '../public/js/sounds.js';
import { OPTIONS } from '../public/js/settings.js';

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

test('volume: 100% is three quarters of the old level, and the Volume option lowers it', () => {
  assert.equal(MAX_VOLUME, 0.45);
  assert.deepEqual(OPTIONS.soundVolume.values, [1, 0.75, 0.5, 0.25]);
  assert.equal(OPTIONS.soundVolume.default, 1);
  const made = [];
  const player = createSoundPlayer({ level: 0.5, makeAudio: src => { const a = { src, play: () => Promise.resolve(), pause() {} }; made.push(a); return a; } });
  player.play('move');
  assert.equal(made[0].volume, 0.225);
  player.setLevel(0.25);
  assert.equal(made[0].volume, 0.1125); // also the sounds already loaded
  player.play('check');
  assert.equal(made[1].volume, 0.1125);
});

test('the sounds are low and soft: almost nothing above 1 kHz, gentle start', () => {
  for (const name of SOUNDS) {
    const buf = readFileSync(new URL(`../public/sounds/${name}.wav`, import.meta.url));
    const x = [];
    for (let i = 44; i + 1 < buf.length; i += 2) x.push(buf.readInt16LE(i) / 32768);
    // Energy of the first difference relative to the signal: high for bright sounds
    let e = 0, d = 0;
    for (let i = 1; i < x.length; i++) { e += x[i] ** 2; d += (x[i] - x[i - 1]) ** 2; }
    const brightHz = Math.sqrt(d / e) * 44100 / (2 * Math.PI); // ~ the main frequency of a pure tone
    assert.ok(brightHz < 700, `${name} is bright (${Math.round(brightHz)} Hz)`);
    assert.ok(Math.abs(x[0]) < 0.01, `${name} starts without a click`);
  }
});
