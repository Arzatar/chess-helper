// Makes the move sounds in public/sounds (docs/design.md §4.3): move, capture and check. They are
// synthesized here, not recorded or downloaded, so they are part of this project and share its
// license (GPL-3.0). They repeat on every move, so they are low and soft: tones between 250 and
// 500 Hz with no bright overtones, a gentle start instead of a click, and a dull thud of noise
// filtered below ~200 Hz. Run with: node scripts/make-sounds.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RATE = 44100;
const OUT = fileURLToPath(new URL('../public/sounds/', import.meta.url));

// Repeatable noise (the same files on every run)
let seed = 12345;
const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };

/**
 * A soft tone: frequency (Hz), decay time (s), amplitude, start (s). It rises over `attack` seconds
 * (no click) and its pitch settles from slightly above, like a felt mallet on wood.
 */
const soft = (f, decay, amp, start = 0, attack = 0.005, drop = 0.12) => {
  let phase = 0, last = 0;
  return t => {
    if (t < start) return 0;
    const u = t - start;
    phase += 2 * Math.PI * f * (1 + drop * Math.exp(-u / 0.02)) * (u - last);
    last = u;
    const rise = u < attack ? 0.5 - 0.5 * Math.cos(Math.PI * u / attack) : 1;
    return amp * rise * Math.exp(-u / decay) * Math.sin(phase);
  };
};
/** A dull thud: noise filtered low (one-pole, ~200 Hz), with a soft start. */
function thud(decay, amp, start = 0, smooth = 0.03) {
  let last = 0;
  return t => {
    if (t < start) return 0;
    const u = t - start;
    last += smooth * (noise() - last);
    return amp * Math.min(1, u / 0.003) * Math.exp(-u / decay) * last * 8;
  };
}

function render(seconds, parts, peak) {
  const n = Math.round(seconds * RATE);
  const data = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    data[i] = parts.reduce((sum, p) => sum + p(t), 0);
  }
  // Fade in over 2 ms and out over the last 30 ms, so there are no pops; then normalize to `peak`
  const fadeIn = RATE * 0.002, fadeOut = RATE * 0.03;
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
  // A soft, low "tock", like a piece set down on a felt board
  move: render(0.18, [soft(310, 0.045, 1), soft(620, 0.02, 0.12), thud(0.012, 0.35)], 0.29),
  // The same, a little lower and fuller, twice: one piece leaves, the other lands
  capture: render(0.24, [soft(260, 0.05, 1), thud(0.014, 0.4), soft(230, 0.055, 0.85, 0.055), thud(0.012, 0.3, 0.055)], 0.43),
  // Two low, round notes rising a third (G4, B4): noticeable, never sharp
  check: render(0.5, [soft(392, 0.14, 0.9, 0, 0.012, 0), soft(784, 0.05, 0.06, 0, 0.012, 0), soft(494, 0.16, 0.8, 0.1, 0.012, 0), soft(988, 0.05, 0.05, 0.1, 0.012, 0)], 0.37),
};

mkdirSync(OUT, { recursive: true });
for (const [name, samples] of Object.entries(SOUNDS)) {
  writeFileSync(`${OUT}${name}.wav`, wav(samples));
  console.log(`${name}.wav: ${Math.round(samples.length / RATE * 1000)} ms`);
}
