// Move sounds (docs/design.md §4.3): move, capture and check, one per move, by priority (check, then
// capture, then move; castling and promotion use the move sound). They mark a move just made on the
// board, never navigation. The files are in public/sounds, made by scripts/make-sounds.mjs.

export const SOUNDS = ['move', 'capture', 'check'];

/**
 * The sound for a move given in SAN, or null when there must be none: `navigating` is true when
 * the move was only stepped to (arrows, wheel, move list, chart), not played.
 */
export function soundFor(san, { navigating = false } = {}) {
  if (navigating || typeof san !== 'string' || !san) return null;
  if (/[+#]/.test(san)) return 'check';
  if (san.includes('x')) return 'capture';
  return 'move';
}

// The loudest the sounds play (Volume 100% in Settings): three quarters of what 1.15.0 used, since they
// repeat on every move. The Volume option scales it down from there.
export const MAX_VOLUME = 0.45;

/**
 * Plays the sounds. A new sound cuts the one that is still playing, so they never pile up.
 * `makeAudio` builds an audio element from a URL (the browser's Audio by default); `level` is the
 * Volume setting, from 0 to 1.
 */
export function createSoundPlayer({ makeAudio = src => new Audio(src), level = 1 } = {}) {
  let volume = MAX_VOLUME * level;
  const cache = new Map();
  let playing = null;
  const get = kind => {
    if (!cache.has(kind)) {
      const audio = makeAudio(`/sounds/${kind}.wav`);
      audio.preload = 'auto';
      audio.volume = volume;
      cache.set(kind, audio);
    }
    return cache.get(kind);
  };
  return {
    /** Changes the volume (the Volume setting, 0 to 1), also of the sounds already loaded. */
    setLevel(value) {
      volume = MAX_VOLUME * value;
      for (const audio of cache.values()) audio.volume = volume;
    },
    /** Loads the files ahead, so the first move does not wait for them. */
    preload() { SOUNDS.forEach(get); },
    play(kind) {
      if (!SOUNDS.includes(kind)) return;
      const audio = get(kind);
      if (playing && playing !== audio) playing.pause();
      playing = audio;
      try { audio.currentTime = 0; } catch { /* not loaded yet */ }
      const p = audio.play();
      if (p?.catch) p.catch(() => { /* blocked or no audio device: the move is still shown */ });
    },
  };
}
