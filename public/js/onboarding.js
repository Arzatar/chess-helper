// First run and one-time notices (docs/redesign-plan.md, Phase 6). Pure functions, shared by the
// page and the tests: which "What's new" notes to show after an update, and which one-time tip
// fits what is on screen. What was already seen is kept in settings.json (STATE in settings.js),
// like the board tip of Phase 3.

/** -1, 0 or 1, comparing "1.13.1" with "1.14.0" part by part (a missing or empty version is 0.0.0). */
export function compareVersions(a, b) {
  const parts = v => String(v || '0.0.0').split('.').map(n => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  return 0;
}

/**
 * The version whose notes the "What's new" card shows, or null: the newest version that has notes,
 * is newer than the one already seen and is not newer than the one running. A version without
 * notes (a small fix) shows nothing.
 */
export function whatsNewVersion(seen, running, versionsWithNotes) {
  if (!running || compareVersions(seen, running) >= 0) return null;
  const fits = versionsWithNotes.filter(v => compareVersions(v, seen) > 0 && compareVersions(v, running) <= 0);
  return fits.sort(compareVersions).at(-1) ?? null;
}

/**
 * One-time tips for what cannot be seen on screen (audit A12), in the order they are offered, with
 * the settings.json flag that remembers each one and when it is useful.
 * ctx: { moves (in the game), chart (the advantage chart is shown) }.
 */
export const TIPS = [
  { id: 'wheel', flag: 'tipWheelSeen', fits: ctx => ctx.moves >= 2 },
  { id: 'chart', flag: 'tipChartSeen', fits: ctx => !!ctx.chart },
  { id: 'draw', flag: 'tipDrawSeen', fits: ctx => ctx.moves >= 2 },
];

/** The first tip not seen yet that fits the screen, or null. `settings` holds the flags. */
export function nextTip(settings, ctx) {
  return TIPS.find(tip => !settings[tip.flag] && tip.fits(ctx))?.id ?? null;
}

/** The flag of a tip ("wheel" → "tipWheelSeen"). */
export const tipFlag = id => TIPS.find(tip => tip.id === id)?.flag;
