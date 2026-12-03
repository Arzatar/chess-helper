// Makes the move sounds in public/sounds (docs/design.md §4.3): move, capture and check. They are
// synthesized here, not recorded or downloaded, so they are part of this project and share its
// license (GPL-3.0). Short (300 ms or less) and soft. Run with: node scripts/make-sounds.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RATE = 44100;
const OUT = fileURLToPath(new URL('../public/sounds/', import.meta.url));

// Repeatable noise (the same files on every run)
let seed = 12345;
const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };

/** A damped sine: frequency (Hz), decay time (s), amplitude, start (s). */
const tone = (f, decay, amp, start = 0) => t => (t < start ? 0 : amp * Math.exp(-(t - start) / decay) * Math.sin(2 * Math.PI * f * (t - start)));
/** A short burst of filtered noise (the "click" of wood on wood). */
function click(decay, amp, start = 0, smooth = 0.35) {
  let last = 0;
  return t => {
    if (t < start) return 0;
    last += smooth * (noise() - last); // one-pole low-pass
    return amp * Math.exp(-(t - start) / decay) * last;
  };
}

function render(seconds, parts, peak) {
  const n = Math.round(seconds * RATE);
  const data = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    data[i] = parts.reduce((sum, p) => sum + p(t), 0);
  }
  // Fade in over 1 ms and out over the last 15 ms, so there are no pops; then normalize to `peak`
  const fadeIn = RATE * 0.001, fadeOut = RATE * 0.015;
  for (let i = 0; i < n; i++) data[i] *= Math.min(1, i / fadeIn, (n - 1 - i) / fadeOut);
  const max = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return data.map(v => (v / max) * peak);
}

function wav(samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return buf;
}

const SOUNDS = {
  // A soft wooden "tock"
  move: render(0.12, [click(0.004, 1), tone(1150, 0.018, 0.9), tone(520, 0.03, 0.6)], 0.55),
  // Two quick, heavier knocks
  capture: render(0.16, [click(0.006, 1), tone(820, 0.025, 0.8), tone(380, 0.04, 0.7), click(0.006, 0.8, 0.032), tone(700, 0.025, 0.6, 0.032)], 0.7),
  // A short two-note chime (a fifth), still soft
  check: render(0.3, [tone(988, 0.09, 0.6), tone(1480, 0.07, 0.35), tone(1319, 0.09, 0.5, 0.07), tone(1976, 0.06, 0.25, 0.07)], 0.45),
};

mkdirSync(OUT, { recursive: true });
for (const [name, samples] of Object.entries(SOUNDS)) {
  writeFileSync(`${OUT}${name}.wav`, wav(samples));
  console.log(`${name}.wav: ${Math.round(samples.length / RATE * 1000)} ms`);
}
