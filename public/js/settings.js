// User settings (docs/design.md §5.9): the options of the Settings page, their allowed values and
// defaults. They are stored by the server in settings.json in the data folder (GET/PUT
// /api/settings), so they survive updates and the desktop shell can read them too. The file only
// holds what the user chose: a missing option means its default, and "Reset" removes it again.
// This module is shared by the page, the server and the tests, so it has no browser code.

/** Every option: its default and the values it accepts (the first matching type wins). */
export const OPTIONS = {
  language: { default: 'en', values: ['en', 'es'] },
  theme: { default: 'dark', values: ['dark', 'light', 'system'] },
  sounds: { default: false, values: [false, true] }, // off until the user turns them on
  soundVolume: { default: 1, values: [1, 0.75, 0.5, 0.25] },
  board: { default: 'blue', values: ['blue', 'brown', 'green'] },
  squareCoords: { default: false, values: [false, true] },
  animation: { default: true, values: [true, false] },
  notation: { default: 'letters', values: ['letters', 'figurines'] },
  analysisDepth: { default: 20, values: [16, 20, 24] },
  multipv: { default: 3, values: [1, 2, 3, 5] },
  liveDepth: { default: 30, values: [24, 30, 40, 0] }, // 0: no limit
  engineArrows: { default: false, values: [true, false] },
  maxCpu: { default: 0.75, values: [0.5, 0.75, 0.9] },
  reduceMotion: { default: 'system', values: ['system', 'on', 'off'] },
  singleKeys: { default: true, values: [true, false] },
};

/**
 * Values the app keeps in the same file that are not options: the last view and one-time notices
 * (public/js/onboarding.js). `seenVersion` is the last version whose "What's new" was handled; a
 * fresh install gets its own version on the first start, so it is not told about changes.
 */
export const STATE = {
  lastView: { default: 'game', values: ['game', 'new', 'practice'] },
  boardTipSeen: { default: false, values: [false, true] },
  seenVersion: { default: '', check: v => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) },
  tipWheelSeen: { default: false, values: [false, true] },
  tipChartSeen: { default: false, values: [false, true] },
  tipDrawSeen: { default: false, values: [false, true] },
};

const ALL = { ...OPTIONS, ...STATE };

/** True if `value` is allowed for `key`. */
export const isValid = (key, value) => !!ALL[key] && (ALL[key].check ? ALL[key].check(value) : ALL[key].values.includes(value));

/** A value read from a form control (always a string) turned into the option's type. */
export function parseValue(key, text) {
  const def = ALL[key]?.default;
  if (typeof def === 'boolean') return text === true || text === 'true';
  if (typeof def === 'number') return Number(text);
  return String(text);
}

/** What is stored, cleaned: only known keys with allowed values (anything else is dropped). */
export function sanitize(stored) {
  const out = {};
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return out;
  for (const [key, value] of Object.entries(stored)) if (isValid(key, value)) out[key] = value;
  return out;
}

/** The settings in use: what is stored, with every missing or invalid option at its default. */
export function resolve(stored) {
  const clean = sanitize(stored);
  return Object.fromEntries(Object.entries(ALL).map(([key, o]) => [key, key in clean ? clean[key] : o.default]));
}

/** A changed copy of what is stored: `key` set to `value` (an invalid value is ignored). */
export function change(stored, key, value) {
  return isValid(key, value) ? { ...sanitize(stored), [key]: value } : sanitize(stored);
}

/**
 * "Reset": the option goes back to its default. The language is kept written down (it is how the
 * app knows the user already chose it), every other option is removed from the file.
 */
export function reset(stored, key) {
  const out = sanitize(stored);
  delete out[key];
  if (key === 'language') out.language = OPTIONS.language.default;
  return out;
}

/** "Reset all": every option back to its default; the language and the app's own state stay. */
export function resetAll(stored) {
  const clean = sanitize(stored);
  return Object.fromEntries(Object.entries(clean).filter(([key]) => key === 'language' || key in STATE));
}

export const isDefault = (stored, key) => resolve(stored)[key] === ALL[key].default;

/**
 * Versions before 1.11 kept the processor limit in the browser's storage (`maxCpu`). It is carried
 * over into the settings once and removed from there. `storage` has getItem/removeItem.
 * Returns { stored, changed }.
 */
export function carryOver(stored, storage) {
  let old = null;
  try { old = storage?.getItem('maxCpu'); } catch { /* no storage */ }
  if (old == null) return { stored, changed: false };
  try { storage.removeItem('maxCpu'); } catch { /* no storage */ }
  const value = Number(old);
  if ('maxCpu' in sanitize(stored) || !isValid('maxCpu', value)) return { stored, changed: false };
  return { stored: change(stored, 'maxCpu', value), changed: true };
}

/** The theme to draw: 'dark' or 'light' ("Follow Windows" asks the system). */
export const themeFor = (theme, systemDark) => (theme === 'system' ? (systemDark ? 'dark' : 'light') : theme);

/** Whether motion is reduced: "Follow Windows" asks the system. */
export const motionReduced = (setting, systemReduce) => (setting === 'system' ? !!systemReduce : setting === 'on');
