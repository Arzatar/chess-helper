import { Chess, validateFen } from 'chess.js';
import { Chessground } from 'chessground';
import { EngineClient } from './engine.js';
import { winPct, formatScore, analyzeGame, CLASSES, CLASS_ORDER } from './eval.js';
import { classIcon } from './icons.js';
import { icon, kingIcon, installIcons } from './ui-icons.js';
import { formatNumber, formatEval, formatEvalFor, evalLevel, evalLevelText, advantageWords } from './format.js';
import { openingName } from './openings.js';
import { t, has, lookup, setLanguage, language, intlLocale, onLanguageChange, LANGUAGES } from './i18n.js';
import { displaySan, sanHtml, sanTextHtml, setNotation } from './notation.js';
import { soundFor, createSoundPlayer } from './sounds.js';
import { parseTypedMove, moveWords, moveAnnouncement, turnWords, describePosition } from './board-access.js';
import { explainMove, bestMoveKind } from './explain.js';
import {
  createGame, addMove, undoMoves, setSide, setResult, setTitle, replay, fenAt, canOverwrite,
  recordAnalysis, pendingAnalysis, analysisResults, isFullyAnalyzed, withSummary, parseGame,
  defaultTitle, sideName, importKey, playedDate, endReason, botSide, HUMAN, START_FEN, gameClocks,
} from './game.js';
import { splitPgn, gameFromPgn, ownerOf, colorOf } from './import.js';
import {
  exercisesFrom, convertFrom, judgeConvert, scoreText, CONVERT_MOVES, MASTERED, dedupe, judge, KINDS, kindOf, recordAttempt,
  countStatus, inGroup, pickNext, nextReview, statusOf, migrateProgress, entryOf, dayKey, daysBetween,
} from './practice.js';
import * as Review from './review.js';
import { parseTimeControl, moveTimes, clocksAt, formatClock, formatSpent, pressureLimits, pressureText } from './clock.js';
import { possibleCastling, buildFen, positionProblems, parseFenParts, pieceBudget, MAX_EXTRA, START_BOARD } from './position.js';
import * as Settings from './settings.js';
import { whatsNewVersion, nextTip, tipFlag } from './onboarding.js';

const $ = id => document.getElementById(id);
const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
installIcons(); // interface icons (data-icon attributes, king icons)

// ---------------------------------------------------------------- Language and settings
// Settings live on the server (settings.json in the data folder), so they survive updates and the
// desktop shell can read them too (public/js/settings.js has the options). Loaded before anything
// is drawn. `stored` is what the file holds (only what the user chose); `settings` is what is in
// use, with the defaults filled in.
function storageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* no storage */ } }
let storageArea = null;
try { storageArea = localStorage; } catch { /* no storage */ }

let stored = {};
try { stored = Settings.sanitize(await (await fetch('/api/settings')).json()); } catch { /* defaults */ }
const carried = Settings.carryOver(stored, storageArea); // the processor limit of versions before 1.11
stored = carried.stored;
let settings = Settings.resolve(stored);
setLanguage(settings.language);
setNotation(settings.notation);

// Theme, board color and motion. "Follow Windows" listens to the system and recolors at once,
// including the desktop window's title bar buttons.
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const motionReducedNow = () => Settings.motionReduced(settings.reduceMotion, motionQuery.matches);
function applyAppearance() {
  const root = document.documentElement;
  const theme = Settings.themeFor(settings.theme, darkQuery.matches);
  if (theme === 'light') root.dataset.theme = 'light'; else delete root.dataset.theme;
  root.dataset.board = settings.board;
  if (settings.reduceMotion === 'on') root.dataset.motion = 'reduce'; else delete root.dataset.motion;
  storageSet('ui-cache', JSON.stringify({ theme, board: settings.board })); // read by index.html before the first paint
  const css = getComputedStyle(root);
  const role = name => css.getPropertyValue(name).trim();
  window.desktop?.setTitleBarColors?.({ color: role('--bg-2'), symbolColor: role('--text'), background: role('--bg') });
}
applyAppearance();

/** Fills the fixed texts of index.html: data-i18n (text) and data-i18n-<attribute> (title, aria-label, placeholder). */
function applyStaticTexts(root = document) {
  document.documentElement.lang = language();
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  const ATTRS = { title: 'i18nTitle', 'aria-label': 'i18nAriaLabel', placeholder: 'i18nPlaceholder' };
  for (const [attr, data] of Object.entries(ATTRS)) {
    root.querySelectorAll(`[data-i18n-${attr}]`).forEach(el => el.setAttribute(attr, t(el.dataset[data])));
  }
  renderOptionTexts();
}

// Numbers inside the texts of a few fixed options ("75%")
const percent = x => new Intl.NumberFormat(intlLocale(language()), { style: 'percent', maximumFractionDigits: 0 }).format(x);
function renderOptionTexts() {
  document.querySelectorAll('[data-pct]').forEach(el => { el.textContent = percent(+el.dataset.pct); });
}
applyStaticTexts();

// Saving: one request at a time, always the latest state
let settingsSaving = Promise.resolve();
function persistSettings() {
  const body = JSON.stringify(stored);
  settingsSaving = settingsSaving.then(async () => {
    try {
      const r = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
      if (!r.ok) throw await responseError(r);
    } catch (err) {
      showError(t('app.settings.saveError', { error: err.message }));
    }
  });
  return settingsSaving;
}
if (carried.changed) persistSettings();

// Server errors come as { error: '<code>', detail? }; each code has a text in the server catalog
function serverText(body, status) {
  const code = typeof body?.error === 'string' ? body.error : null;
  if (code && has(`server.${code}`)) return t(`server.${code}`, body);
  return t('app.errors.server', { detail: body?.detail || code || status });
}
// Engine errors over the WebSocket carry a code too ('engine-error'), on err.code or as the message
function engineErrorText(err) {
  const code = err?.code || err?.message;
  if (code && has(`server.${code}`)) return t(`server.${code}`, { detail: err.detail ?? '', ...err });
  return err?.message || String(err);
}
async function responseError(r) {
  let body = null;
  try { body = await r.json(); } catch { /* not JSON */ }
  return new Error(serverText(body, r.status));
}

const engine = new EngineClient();
let status = null; // data from /api/status
let openingBook = null; // opening database (Book moves), loaded at start

// Bot names are proper names (the same in every language); their descriptions are in the catalog.
// The avatar is an icon name (ui-icons.js).
const BOTS = [
  { id: 'pipo',      name: 'Pipo',      elo: 400,   avatar: 'egg' },
  { id: 'lola',      name: 'Lola',      elo: 700,   avatar: 'turtle' },
  { id: 'bruno',     name: 'Bruno',     elo: 1000,  avatar: 'cat' },
  { id: 'clara',     name: 'Clara',     elo: 1350,  avatar: 'bird' },
  { id: 'diego',     name: 'Diego',     elo: 1650,  avatar: 'dog' },
  { id: 'elena',     name: 'Elena',     elo: 1950,  avatar: 'feather' },
  { id: 'fausto',    name: 'Fausto',    elo: 2250,  avatar: 'flame' },
  { id: 'magna',     name: 'Magna',     elo: 2700,  avatar: 'crown' },
  { id: 'stockfish', name: 'Stockfish', elo: 'max', avatar: 'bot' },
];
const customBot = elo => ({ name: 'Bot', elo, avatar: 'sliders-horizontal' });
// A bot's level in words (docs/design.md §5.4): Beginner up to 850, Intermediate up to 1500,
// Advanced up to 2100, Master above (and full strength)
const levelOf = elo => (elo === 'max' || elo > 2100 ? 'master' : elo > 1500 ? 'advanced' : elo > 850 ? 'intermediate' : 'beginner');
const levelText = elo => t(`app.level.${levelOf(elo)}`);
// Icon of a bot, by name: games saved by older versions keep an emoji in `avatar`
const avatarIcon = bot => icon(BOTS.find(b => b.name === bot.name)?.avatar || 'sliders-horizontal', { className: 'avatar' });
const botDesc = bot => (bot.id ? t(`app.bots.${bot.id}`) : t('app.bots.custom', { elo: bot.elo }));

// ---------------------------------------------------------------- State
const S = {
  view: 'game',          // 'game' (play and analyze) | 'new' (set up the board and choose who plays) | 'practice'
  orientation: 'white',
  game: createGame(),    // the current game (see game.js): source of truth for moves and analysis
  ply: 0,                // position being viewed on the main line
  variation: null,       // { basePly, moves: [], ply } — exploration that never changes the game
  review: null,          // analysis in progress: { depth, total, done, running }
  analysis: null,        // analyzeGame result over what is analyzed: { info, accuracy, opening }
  live: {},              // live analysis: { fen, multipv, depth, lines, done }
  engineOn: true,
  multipv: settings.multipv,
  liveDepth: settings.liveDepth || null, // null: no limit
  bot: { thinking: false, token: 0, hint: 0, paused: false }, // hint: step of the hint (0 none, 1 what to look for, 2 which piece, 3 the move)
  setup: { w: 'human', b: 'bot:3', customElo: 1500, position: null }, // "Play" panel (position: the board set up)
  edit: null,            // board being edited: { board, turn, off (castling rights unticked), brush (piece to place | 'eraser' | null) }
  history: { open: false, list: [], filter: '', loaded: false }, // loaded: the list came from the server at least once
  practice: { list: null, progress: null, group: 'all', cur: null, loading: false }, // Practice tab
  batch: null,           // analysis of several history games: { ids, index, done, total, depth, stopped, cancel }
  keys: null,            // guided review of key moments (review.js state) or null
  fullSummary: false,    // the full summary (table by category) is open
  legendOpen: false,     // "What does each category mean?" is open in the full summary
  whatsNew: null,        // version whose "What's new" card is on screen
  threat: null,          // "Show threat": { fen, loading, uci, move } for the position on the board
  boardMsg: null,        // the line under the board: { fen, render, cls } (typed move, threat, description)
};

// ---------------------------------------------------------------- Chess utilities
const uciToObj = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const toRecord = m => ({ san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to, fen: m.after, before: m.before, color: m.color });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const colorName = c => (c === 'w' ? 'white' : 'black');
const other = c => (c === 'w' ? 'b' : 'w');

function applyMove(fen, mv) {
  const c = new Chess(fen);
  try { return toRecord(c.move(typeof mv === 'string' ? uciToObj(mv) : mv)); } catch { return null; }
}

function legalDests(chess) {
  const dests = new Map();
  for (const m of chess.moves({ verbose: true })) {
    if (!dests.has(m.from)) dests.set(m.from, []);
    dests.get(m.from).push(m.to);
  }
  return dests;
}

// Turns a UCI line into SAN with move numbers ("12." for White, "12…" for Black).
function pvToSan(fen, pv, max = 16) {
  const c = new Chess(fen);
  let num = +fen.split(' ')[5] || 1;
  const out = [];
  for (const u of pv.slice(0, max)) {
    let m;
    try { m = c.move(uciToObj(u)); } catch { break; }
    const prefix = m.color === 'w' ? `${num}.` : (out.length === 0 ? `${num}…` : '');
    out.push({ san: m.san, prefix });
    if (m.color === 'b') num++;
  }
  return out;
}

/** "12. Nf3" / "12… Nc6" as HTML, in the chosen notation (letters of the interface language or figurines). */
function moveLabel(fenBefore, san) {
  const [, turn, , , , full] = fenBefore.split(' ');
  return `${full}${turn === 'w' ? '.' : '…'} ${sanHtml(san)}`;
}

function terminalScore(c) {
  if (c.isCheckmate()) return { mate: 0, win: c.turn() === 'w' ? 'b' : 'w' };
  if (c.isGameOver()) return { cp: 0 };
  return null;
}

// How a game ended, from the stored code (game.js END_REASONS); unknown old texts are shown as they are
const reasonText = code => (code && has(`app.reason.${code}`) ? t(`app.reason.${code}`) : code || '');

function gameOverText(c) {
  const code = endReason(c);
  return code === 'checkmate' ? t(`app.reason.checkmateWins.${c.turn() === 'w' ? 'b' : 'w'}`) : reasonText(code);
}

const resultText = result => t(result === '1/2-1/2' ? 'app.result.draw' : result === '1-0' ? 'app.result.whiteWins' : 'app.result.blackWins');
/** "0-1 · Black wins (resignation)" (design.md §7.7). */
function resultWords(r) {
  const reason = r.reason && has(`app.reasonShort.${r.reason}`) ? t(`app.reasonShort.${r.reason}`) : null;
  const values = { score: r.result, result: resultText(r.result), reason };
  return t(reason ? 'app.players.finished' : 'app.players.finishedPlain', values);
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const badge = cls => `<span class="badge" title="${esc(`${CLASSES[cls].label}: ${CLASSES[cls].meaning}`)}">${classIcon(cls)}</span>`;
const eloLabel = elo => (elo === 'max' ? t('chess.bot.max') : elo);
/** "Clara (1350 · Intermediate)" */
const botLabel = bot => t('app.bots.label', { name: bot.name, elo: eloLabel(bot.elo), level: levelText(bot.elo) });
const dateText = (d, withTime = false) => new Intl.DateTimeFormat(intlLocale(language()), withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(d);
const dayText = day => dateText(new Date(`${day}T12:00`));

// Short confirmations ("PGN copied"), optionally with one action: "Game deleted · Undo". Errors
// never go here: they use showError (stays until closed). While an Undo is shown, Ctrl+Z does it.
// action: { label, run, undo (true: Ctrl+Z runs it) }
function toast(text, ms = 2600, action = null) {
  const el = $('toast');
  $('toastText').textContent = text;
  toast.action = action;
  $('toastAction').classList.toggle('hidden', !action);
  if (action) {
    $('toastAction').textContent = action.label;
    $('toastAction').title = action.undo ? t('app.undoTip') : '';
  }
  el.classList.remove('hidden');
  toast.ms = ms;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(hideToast, ms);
}
function hideToast() {
  clearTimeout(toast.timer);
  toast.action = null;
  $('toast').classList.add('hidden');
}
$('toast').addEventListener('mouseenter', () => clearTimeout(toast.timer));
$('toast').addEventListener('mouseleave', () => { if (!$('toast').contains(document.activeElement)) toast.timer = setTimeout(hideToast, 1500); });
$('toast').addEventListener('focusin', () => clearTimeout(toast.timer));
$('toast').addEventListener('focusout', () => { toast.timer = setTimeout(hideToast, 1500); });
$('toastAction').onclick = () => {
  const action = toast.action;
  hideToast();
  action?.run();
};
/** Runs the Undo of the notice on screen (Ctrl+Z); false if there is none. */
function undoFromToast() {
  const action = toast.action;
  if (!action?.undo || $('toast').classList.contains('hidden')) return false;
  hideToast();
  action.run();
  return true;
}

// Errors and messages that need the user: a banner that stays until it is closed.
function showError(text) {
  $('bannerText').textContent = text;
  $('banner').classList.remove('hidden');
}
const hideError = () => $('banner').classList.add('hidden');
$('bannerClose').onclick = hideError;

// ---------------------------------------------------------------- Current game (derived)
const mainMoves = () => replay(S.game); // { san, uci, from, to, color, fen }
const mainFen = ply => fenAt(S.game, ply);
const sideOf = color => S.game.sides[color];
const isBot = color => sideOf(color).type === 'bot';
const hasBot = () => isBot('w') || isBot('b');
const hasHuman = () => !isBot('w') || !isBot('b');
const atEnd = () => !S.variation && S.ply === S.game.moves.length;
const turnOf = fen => fen.split(' ')[1];

// Position being viewed and the last move made to reach it.
function current() {
  const kb = keyBoardState();
  if (kb) return { fen: kb.fen, last: null };
  const v = S.variation;
  if (v) return { fen: v.moves[v.ply - 1].fen, last: v.moves[v.ply - 1] };
  return { fen: mainFen(S.ply), last: mainMoves()[S.ply - 1] };
}

// ---------------------------------------------------------------- Board
const cg = Chessground($('board'), {
  coordinates: true,
  coordinatesOnSquares: settings.squareCoords,
  // The guide's --dur-med (200 ms); none with "reduce motion" or with "Piece animation" off
  animation: {
    enabled: settings.animation && !motionReducedNow(),
    duration: parseInt(getComputedStyle(document.documentElement).getPropertyValue('--dur-med'), 10) || 200,
  },
  highlight: { lastMove: true, check: true },
  movable: { free: false, showDests: true, events: { after: onBoardMove } },
  premovable: { enabled: false },
  draggable: { showGhost: true },
  // Your drawings are orange, never green, so they are not confused with the best move; the app's
  // arrows use their own brushes (design.md §3.6)
  drawable: {
    enabled: true,
    visible: true,
    onChange: shapes => { if (shapes.length) tipSeen('draw'); },
    brushes: {
      green: { key: 'g', color: cssVar('--arrow-mine'), opacity: 1, lineWidth: 10 },
      best: { key: 'best', color: cssVar('--arrow-best'), opacity: 1, lineWidth: 10 },
      threat: { key: 'threat', color: cssVar('--arrow-threat'), opacity: 1, lineWidth: 7 },
    },
  },
  events: { change: onEditChange, select: onSquareSelect },
});

/** Board options from Settings › Board (coordinates on every square need the board drawn again). */
function applyBoardOptions() {
  cg.set({ animation: { enabled: settings.animation && !motionReducedNow() } });
  if (cg.state.coordinatesOnSquares !== settings.squareCoords) {
    cg.set({ coordinatesOnSquares: settings.squareCoords });
    cg.redrawAll();
  }
}

// Can the user move in the position being viewed? In a variation, always (it is exploration);
// in the game, only if you play that side and no bot is thinking.
function canUserMove(fen) {
  if (S.variation) return true;
  if (S.keys && !['left', 'end'].includes(S.keys.state)) return false; // the review: moves only to retry
  if (S.bot.thinking) return false;
  return !isBot(turnOf(fen));
}

function updateBoard() {
  if (S.view === 'practice') return applyPracticeBoard();
  if (S.edit) return applyEditBoard();
  const kb = keyBoardState();
  if (kb) {
    const kc = new Chess(kb.fen);
    const kturn = colorName(kc.turn());
    const can = kb.movable === kc.turn();
    cg.set({
      fen: kb.fen, orientation: S.orientation, turnColor: kturn, lastMove: kb.last, check: kc.inCheck() ? kturn : false,
      movable: { color: can ? kturn : undefined, dests: can ? legalDests(kc) : new Map() },
    });
    return cg.setAutoShapes(kb.shapes);
  }
  const node = current();
  const c = new Chess(node.fen);
  const turn = colorName(c.turn());
  const movable = canUserMove(node.fen) ? turn : undefined;
  cg.set({
    fen: node.fen,
    orientation: S.orientation,
    turnColor: turn,
    lastMove: node.last ? [node.last.from, node.last.to] : undefined,
    check: c.inCheck() ? turn : false,
    movable: { color: movable, dests: movable ? legalDests(c) : new Map() },
  });
  updateShapes();
}

// Icon over the top right corner of the square (a square is 100×100)
function badgeSvg(cls) {
  return classIcon(cls, { size: 42, x: 63, y: -5 });
}

function updateShapes() {
  // Arrows and badges belong to the game view: in Practice they would give away the solution
  if (S.view === 'practice') return cg.setAutoShapes(S.practice.cur?.shapes || []);
  if (S.edit) return cg.setAutoShapes([]);
  const kb = keyBoardState();
  if (kb) return cg.setAutoShapes(kb.shapes);
  const shapes = [];
  const fen = current().fen;
  const liveHere = S.live.fen === fen;
  if (S.engineOn && settings.engineArrows && liveHere) {
    S.live.lines.slice(0, 3).forEach((l, i) => {
      if (l?.pv?.[0]) shapes.push({ orig: l.pv[0].slice(0, 2), dest: l.pv[0].slice(2, 4), brush: i === 0 ? 'paleBlue' : 'paleGrey', modifiers: { lineWidth: i === 0 ? 12 : 7 } });
    });
  } else if (S.bot.hint >= 2 && liveHere && S.live.lines[0]?.pv?.[0]) {
    // Hint against a bot: the piece (second step), then the move (third)
    const u = S.live.lines[0].pv[0];
    shapes.push(S.bot.hint >= 3 ? { orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'best' } : { orig: u.slice(0, 2), brush: 'best' });
  }
  // Analysis: the move's symbol and a green arrow with what should have been played
  const info = !S.variation && S.ply > 0 && S.analysis?.info[S.ply - 1];
  if (info) {
    const m = mainMoves()[S.ply - 1];
    shapes.push({ orig: m.to, customSvg: { html: badgeSvg(info.cls) } });
    for (const a of moveArrows(S.ply - 1)) shapes.push({ orig: a.uci.slice(0, 2), dest: a.uci.slice(2, 4), brush: a.kind });
  }
  // "Show threat": the opponent's move as the red arrow (its text is under the board)
  if (S.threat?.uci && S.threat.fen === fen) shapes.push({ orig: S.threat.uci.slice(0, 2), dest: S.threat.uci.slice(2, 4), brush: 'threat' });
  cg.setAutoShapes(shapes);
}

function pickPromotion(color) {
  return new Promise(resolve => {
    const el = $('promo');
    const col = colorName(color);
    el.innerHTML = `<div class="choices cg-wrap">${[['queen', 'q'], ['rook', 'r'], ['bishop', 'b'], ['knight', 'n']]
      .map(([role, p]) => `<piece class="${role} ${col}" data-p="${p}" title="${esc(t(`app.editor.pieces.${col}.${role}`))}"></piece>`).join('')}</div>`;
    el.classList.remove('hidden');
    el.onclick = e => {
      el.classList.add('hidden');
      el.onclick = null;
      resolve(e.target.dataset?.p || null);
    };
  });
}

async function onBoardMove(orig, dest) {
  if (S.edit) return; // in the editor pieces move freely
  const practicing = S.view === 'practice';
  const fen = practicing ? S.practice.cur?.fen : current().fen;
  if (!fen) return;
  const piece = new Chess(fen).get(orig);
  let promotion;
  if (piece?.type === 'p' && (dest[1] === '8' || dest[1] === '1')) {
    promotion = await pickPromotion(piece.color);
    if (!promotion) return refresh();
  }
  const rec = applyMove(fen, { from: orig, to: dest, promotion });
  if (!rec) return refresh();
  playMove(rec);
}

/** A move made by the user (dragged, clicked or typed), sent where it belongs. */
function playMove(rec) {
  if (S.view === 'practice') return practiceMove(rec);
  if (keyBoardState()) {
    moveMade(rec); // a Retry in the review
    return keyReviewMove(rec);
  }
  userMove(rec);
}

// ---------------------------------------------------------------- Sounds and announcements
// docs/design.md §4.3 and §9: one sound per move just played (never while navigating) and the move
// in words for screen readers.
const sounds = createSoundPlayer({ level: settings.soundVolume });
let announceTimer;
/** Says `text` in the board's aria-live region (cleared first, so the same text is said again). */
function announce(text) {
  const el = $('boardAnnounce');
  el.textContent = '';
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { el.textContent = text; }, 30);
}
/** A move was just played on the board (`rec` from applyMove): its sound and its announcement. */
function moveMade(rec, { sound = true } = {}) {
  if (!rec?.before) return;
  if (sound && settings.sounds) {
    const kind = soundFor(rec.san);
    if (kind) sounds.play(kind);
  }
  try {
    const move = new Chess(rec.before).move(uciToObj(rec.uci));
    announce(moveAnnouncement(move));
  } catch { /* not legal there: nothing to say */ }
}

// ---------------------------------------------------------------- Moves
// A move made on the board. In the game: if it is the one that came next, go forward; if not, in
// your own games it replaces the continuation and in imported ones it opens a variation (they are never changed).
function userMove(rec) {
  if (S.variation) { moveMade(rec, { sound: false }); exploreMove(rec); return refresh(); } // redraw and analyze the new position
  const next = S.game.moves[S.ply];
  if (next?.uci === rec.uci) { moveMade(rec, { sound: false }); S.ply++; return refresh(); }
  if (!canOverwrite(S.game)) { moveMade(rec, { sound: false }); S.variation = { basePly: S.ply, moves: [rec], ply: 1 }; return refresh(); }
  moveMade(rec); // playing: your own game changes
  stopReview();
  S.game = addMove(S.game, rec.uci, { atPly: S.ply });
  S.ply++;
  S.bot.hint = false;
  S.bot.token++; // a pending bot move no longer applies…
  S.bot.thinking = false; // …so the bot is not "thinking" any more (afterGameChange asks it again)
  afterGameChange();
}

// A move inside a variation (or one that opens it): never changes the saved game.
function exploreMove(rec) {
  const v = S.variation;
  if (!v) {
    const next = S.game.moves[S.ply];
    if (next?.uci === rec.uci) S.ply++;
    else S.variation = { basePly: S.ply, moves: [rec], ply: 1 };
    return;
  }
  const next = v.moves[v.ply];
  if (next && next.uci === rec.uci) v.ply++;
  else { v.moves.length = v.ply; v.moves.push(rec); v.ply++; }
}

// Plays an engine line from the current position, always as a variation.
function playLine(ucis) {
  for (const u of ucis) {
    const rec = applyMove(current().fen, u);
    if (!rec) break;
    exploreMove(rec);
  }
  refresh();
}

function navigate(to) {
  if (!S.variation) keyLeave();
  const v = S.variation;
  if (v) {
    if (to === 'prev') { if (v.ply > 1) v.ply--; else { S.variation = null; S.ply = v.basePly; } }
    else if (to === 'next') v.ply = Math.min(v.moves.length, v.ply + 1);
    else if (to === 'last') v.ply = v.moves.length;
    else { S.variation = null; S.ply = 0; }
  } else {
    const n = S.game.moves.length;
    S.ply = to === 'first' ? 0 : to === 'last' ? n : Math.max(0, Math.min(n, S.ply + (to === 'next' ? 1 : -1)));
  }
  S.bot.hint = 0;
  refresh();
  maybeBotMove();
}

function gotoPly(ply) {
  keyLeave();
  S.variation = null;
  S.ply = Math.max(0, Math.min(S.game.moves.length, ply));
  refresh();
}

// After any change to the game: end of game, saving, redrawing and the bot's turn.
function afterGameChange() {
  S.keys = null;
  const fen = mainFen(S.game.moves.length);
  const c = new Chess(fen);
  if (c.isGameOver() && !S.game.result) {
    const result = c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
    S.game = setResult(S.game, result, endReason(c));
    setTimeout(() => announce(resultWords(S.game.result)), 600); // after the move itself
  }
  recomputeAnalysis();
  scheduleSave();
  refresh();
  maybeBotMove();
}

// ---------------------------------------------------------------- Bots
// A bot plays when it is its turn in the last position of the game (not in variations or while paused).
function maybeBotMove(retry = 0) {
  if (S.view !== 'game' || S.edit || S.bot.thinking || S.bot.paused || S.variation || S.game.result) return;
  const n = S.game.moves.length;
  const fen = mainFen(n);
  const color = turnOf(fen);
  if (!isBot(color) || new Chess(fen).isGameOver()) return;
  botMove(color, fen, n, retry);
}

async function botMove(color, fen, n, retry = 0) {
  const token = ++S.bot.token;
  S.bot.thinkingToken = token;
  const gameId = S.game.id;
  const bot = sideOf(color).bot;
  S.bot.thinking = true;
  // Watchdog: the bot never stays "thinking" forever; with no answer, it is asked again
  clearTimeout(S.bot.watchdog);
  S.bot.watchdog = setTimeout(() => {
    if (token !== S.bot.token || !S.bot.thinking) return;
    S.bot.token++;
    S.bot.thinking = false;
    maybeBotMove();
  }, 20000);
  refresh();
  const t0 = performance.now();
  let uci;
  try {
    uci = await engine.botMove(fen, bot.elo);
  } catch (err) {
    showError(t('app.players.botError', { error: engineErrorText(err) }));
  }
  // A minimum pause so it looks natural (longer between two bots, so the game can be followed)
  const wait = (hasHuman() ? 450 : 900) - (performance.now() - t0);
  if (wait > 0) await sleep(wait);
  clearTimeout(S.bot.watchdog);
  // The game changed while it was thinking: this answer no longer applies. "Thinking" is cleared
  // unless a newer bot move is already on its way (it has its own token).
  if (token !== S.bot.token || S.game.id !== gameId) {
    if (S.bot.thinkingToken === token) { S.bot.thinking = false; refresh(); maybeBotMove(); }
    return;
  }
  S.bot.thinking = false;
  // No move (the request was replaced on the engine side) or the position changed: ask again
  if (!uci || S.game.moves.length !== n) {
    refresh();
    if (retry < 2) setTimeout(() => maybeBotMove(retry + 1), 300);
    return;
  }
  const followed = S.ply === n && !S.variation; // if you were looking at the end, you keep looking at it
  moveMade(applyMove(fen, uci));
  S.game = addMove(S.game, uci);
  if (followed) S.ply = S.game.moves.length;
  afterGameChange();
}

function undoMove() {
  if (!S.game.moves.length || !canOverwrite(S.game)) return;
  stopReview();
  S.bot.token++;
  S.bot.thinking = false;
  S.bot.hint = false;
  // Against a bot: undo until it is your turn again. Otherwise, one move.
  let g = undoMoves(S.game, 1);
  if (hasBot() && hasHuman()) while (g.moves.length && isBot(turnOf(fenAt(g, g.moves.length)))) g = undoMoves(g, 1);
  S.game = g;
  S.variation = null;
  S.ply = S.game.moves.length;
  afterGameChange();
}

// Resigning acts at once and can be undone right after (design guide, rule 5)
function resign() {
  const human = ['w', 'b'].find(c => !isBot(c));
  if (!human || !hasBot() || S.game.result) return;
  S.bot.token++;
  S.bot.thinking = false;
  S.game = setResult(S.game, human === 'w' ? '0-1' : '1-0', 'resigned');
  afterGameChange();
  const id = S.game.id;
  toast(t('app.players.resigned'), 8000, { label: t('common.undo'), undo: true, run: () => undoResign(id) });
}

/** "Play again": a new game with the same sides, from the same starting position. */
function playAgain() {
  const g = S.game;
  engine.newGame();
  setGame(createGame({ sides: g.sides, source: g.source, startFen: g.startFen }), { orientation: S.orientation });
  scheduleSave();
}

function undoResign(id) {
  if (S.game.id !== id || S.game.result?.reason !== 'resigned') return;
  S.game = setResult(S.game, null);
  S.ply = S.game.moves.length;
  S.variation = null;
  afterGameChange();
  toast(t('app.players.resignUndone'));
}

// Changes who plays a side (also in the middle of a game); it is recorded in the same game.
function changeSide(color, value) {
  const side = sideFromValue(value);
  S.bot.token++;
  S.bot.thinking = false;
  S.game = setSide(S.game, color, side);
  if (side.type === 'bot' && hasHuman()) S.engineOn = $('engineToggle').checked = false;
  afterGameChange();
}

// ---------------------------------------------------------------- Side selectors
function sideOptions(selected, extra = null) {
  const opts = [['human', t('common.you')], ...BOTS.map((b, i) => [`bot:${i}`, botLabel(b)])];
  if (extra) opts.push(extra);
  return opts.map(([v, label]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${esc(label)}</option>`).join('');
}

function sideFromValue(value) {
  if (value === 'human') return HUMAN;
  if (value === 'custom') return botSide(customBot(S.setup.customElo));
  if (value.startsWith('elo:')) return botSide(customBot(+value.slice(4)));
  return botSide(BOTS[+value.split(':')[1]]);
}

// Selector value for the game's current side (a custom bot is added as an option)
function sideValue(side) {
  if (side.type === 'human') return { value: 'human' };
  const i = BOTS.findIndex(b => b.name === side.bot.name && b.elo === side.bot.elo);
  if (i >= 0) return { value: `bot:${i}` };
  const value = `elo:${side.bot.elo}`;
  return { value, extra: [value, botLabel(side.bot)] };
}

const SITE_NAME = site => (/chess\.com/i.test(site || '') ? 'chess.com' : /lichess/i.test(site || '') ? 'Lichess' : null);

function playStatusText() {
  const turn = turnOf(mainFen(S.game.moves.length));
  const r = S.game.result;
  if (r) return resultWords(r);
  if (S.bot.thinking) return t('app.players.thinking', { name: sideOf(turn).bot.name });
  if (S.variation) return t('app.players.exploring');
  if (!atEnd()) return t('app.players.earlier');
  if (S.bot.paused && hasBot()) return t('app.players.paused');
  return t(`app.players.${!isBot(turn) && hasBot() ? 'turnYou' : 'turn'}.${turn}`);
}

function renderPlayers() {
  const imported = !canOverwrite(S.game);
  $('importedInfo').classList.toggle('hidden', !imported);
  $('freeInfo').classList.toggle('hidden', imported || hasBot()); // your own board, nobody to play against
  document.querySelector('.players-card').classList.toggle('imported', imported);
  if (imported) {
    const h = S.game.headers, site = SITE_NAME(h.Site);
    const who = c => {
      const elo = h[c === 'w' ? 'WhiteElo' : 'BlackElo'];
      return `<b>${esc(sideName(S.game, c))}</b>${elo ? ` (${esc(elo)})` : ''}`;
    };
    $('importedInfo').innerHTML = t(site ? 'app.players.importedFrom' : 'app.players.imported', { site: esc(site), white: who('w'), black: who('b') });
  }
  for (const color of ['w', 'b']) {
    const { value, extra } = sideValue(sideOf(color));
    const sel = $(color === 'w' ? 'sideW' : 'sideB');
    sel.innerHTML = sideOptions(value, extra);
    sel.disabled = !canOverwrite(S.game); // in imported games the sides are the real people
  }
  const st = $('playStatus');
  const turn = turnOf(mainFen(S.game.moves.length));
  const r = S.game.result;
  st.classList.toggle('thinking', S.bot.thinking);
  st.textContent = playStatusText();

  const own = canOverwrite(S.game);
  const humanVsBot = hasBot() && hasHuman();
  $('btnHint').hidden = !humanVsBot || !!r;
  $('btnHint').disabled = !!r || S.bot.thinking || !atEnd() || isBot(turn) || S.bot.hint >= 3;
  $('btnHint').textContent = t(S.bot.hint === 1 ? 'app.botHint.more' : S.bot.hint >= 2 ? 'app.botHint.show' : 'app.players.hint');
  renderBotHint();
  $('btnUndo').hidden = !own || !S.game.moves.length;
  $('btnResign').hidden = !humanVsBot || !!r; // once over, the way to the next game takes its place
  // A game against a bot is over (resigned, mate, time…): the next one is one click away. The board
  // stays free to keep exploring the finished game.
  $('btnPlayAgain').classList.toggle('hidden', !botGameOver());
  $('btnPlayAgain').classList.toggle('primary', !keySummaryShown());
  $('btnOtherGame').classList.toggle('hidden', !botGameOver());
  $('btnPause').hidden = !(isBot('w') && isBot('b'));
  $('btnPause').textContent = t(S.bot.paused ? 'app.players.resume' : 'app.players.pause');
  $('btnPause').dataset.icon = S.bot.paused ? 'play' : 'pause';
  // During a game against a bot the engine and the analysis step aside (design.md §5.4)
  const collapse = playingBot() && !S.engineOn;
  $('engineCard').classList.toggle('collapsed', collapse);
  $('engineCollapsed').classList.toggle('hidden', !collapse);
  $('analysisCard').classList.toggle('playing', playingBot());
}

/** A game against a bot that is still going on. */
const playingBot = () => hasBot() && hasHuman() && !S.game.result;

// ---------------------------------------------------------------- Live analysis
let liveTimer, renderQueued = false;

function wantLive() {
  return (S.engineOn || S.bot.hint) && !S.review?.running && !S.batch && S.view === 'game' && !keyHides() && !S.threat?.loading;
}

// Stops the engine, unless it is analyzing history games (that is stopped separately)
function stopEngine() {
  if (!S.batch) engine.stop();
}

function scheduleLive() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(startLive, 60);
}

function startLive() {
  if (!wantLive()) {
    if (S.live.fen) {
      if (!S.review?.running) stopEngine();
      S.live = {};
      renderLiveSoon();
    }
    return;
  }
  const fen = current().fen;
  const multipv = S.engineOn ? S.multipv : 1;
  const depth = S.engineOn ? S.liveDepth : 22;
  if (S.live.fen === fen && S.live.multipv === multipv && S.live.depth === depth) return;
  const live = { fen, multipv, depth, lines: [], done: false };
  S.live = live;
  if (new Chess(fen).isGameOver()) {
    stopEngine();
    live.done = true;
    return renderLiveSoon();
  }
  engine.analyze(fen, { multipv, depth },
    info => { if (S.live === live) { live.lines[info.multipv - 1] = info; renderLiveSoon(); } },
    () => { if (S.live === live) { live.done = true; renderLiveSoon(); } });
  renderLiveSoon();
}

function renderLiveSoon() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderLive();
    updateShapes();
    renderEvalBar();
    renderStatus();
    renderBotHint();
  });
}

const fmtNps = n => (!n ? '' : n >= 1e6 ? t('app.engine.npsM', { n: formatNumber(n / 1e6, 1) }) : t('app.engine.npsK', { n: formatNumber(n / 1e3, 0) }));
const pvEmpty = text => `<div class="pv-empty">${esc(text)}</div>`;

function renderLive() {
  const box = $('pvLines'), meta = $('engineMeta');
  const fen = current().fen;
  const c = new Chess(fen);
  if (!S.engineOn) {
    box.innerHTML = pvEmpty(t(hasBot() && hasHuman() ? 'app.engine.offPlaying' : 'app.engine.off'));
    meta.textContent = t('app.engine.metaOff');
    return;
  }
  if (keyHides()) { box.innerHTML = pvEmpty(t('app.keyReview.hiddenEngine')); meta.textContent = t('app.engine.metaPaused'); return; }
  if (S.review?.running) { box.innerHTML = pvEmpty(t('app.engine.analyzingGame')); meta.textContent = t('app.engine.metaAnalyzing'); return; }
  if (S.batch) { box.innerHTML = pvEmpty(t('app.engine.batchBusy')); meta.textContent = t('app.engine.metaPaused'); return; }
  if (c.isGameOver()) { box.innerHTML = pvEmpty(gameOverText(c)); meta.textContent = t('app.engine.metaOver'); return; }
  const L = S.live;
  const lines = L.fen === fen ? L.lines.filter(Boolean) : [];
  const top = lines[0];
  meta.textContent = !top ? t('app.engine.metaCalculating')
    : t(top.nps ? 'app.engine.meta' : 'app.engine.metaDepth', { depth: `${top.depth}${L.done ? '' : '…'}`, nps: fmtNps(top.nps) });
  box.innerHTML = lines.length
    ? lines.map((l, i) => {
      const san = pvToSan(fen, l.pv);
      const neg = l.score.mate != null ? l.score.win === 'b' : l.score.cp < 0;
      return `<div class="pv-line"><span class="pv-eval ${neg ? 'neg' : ''}">${formatScore(l.score)}</span>` +
        `<span class="pv-moves">${san.map((m, j) => `${m.prefix ? `<span class="num">${m.prefix}</span>` : ''}<span class="mv" data-line="${i}" data-idx="${j}">${sanHtml(m.san)}</span>`).join(' ')}</span></div>`;
    }).join('')
    : pvEmpty(t('app.engine.calculating'));
}

function currentEval() {
  const fen = current().fen;
  const term = terminalScore(new Chess(fen));
  if (term) return term;
  if (S.live.fen === fen && S.live.lines[0]?.score && S.engineOn) return S.live.lines[0].score;
  if (!S.variation) return S.results?.[S.ply]?.score ?? null;
  return null;
}

function renderEvalBar() {
  const bar = $('evalbar'), label = $('evalLabel');
  const sc = keyHides() ? null : currentEval();
  bar.classList.toggle('invisible', keyHides() || (!S.engineOn && !sc));
  bar.classList.toggle('flipped', S.orientation === 'black');
  const w = sc ? winPct(sc) : 50;
  $('evalFill').style.height = `${w}%`;
  label.textContent = sc ? formatEval(sc, 1).replace(/^[+−]/, '') : '';
  // The label goes on the side of the player who is ahead
  const whiteAhead = w >= 50;
  const atBottom = whiteAhead === (S.orientation === 'white');
  label.style.top = atBottom ? 'auto' : '4px';
  label.style.bottom = atBottom ? '4px' : 'auto';
  label.style.color = whiteAhead ? 'var(--on-side-white)' : 'var(--on-side-black)';
}

// ---------------------------------------------------------------- Game analysis (incremental)
// Only positions not yet analyzed at that depth are sent to the engine; the result is stored
// inside the game, so analyzing again after playing on only processes what is new and the
// history keeps a single game.
const BATCH_BUSY = () => toast(t('app.review.batchBusy'), 5000);

function startReview() {
  const depth = +$('reviewDepth').value;
  if (!S.game.moves.length) return toast(t('app.review.noMoves'));
  if (S.batch) return BATCH_BUSY();
  const pending = pendingAnalysis(S.game, depth);
  if (!pending.length) return toast(t('app.review.allDone'));
  stopReview();
  S.keys = null;
  const review = { depth, total: pending.length, done: 0, running: true, started: performance.now() };
  S.review = review;
  S.live = {};
  clearTimeout(liveTimer);
  let lastPaint = 0;
  engine.review(pending.map(p => p.fen), depth, r => {
    if (S.review !== review) return;
    S.game = recordAnalysis(S.game, [{ fen: pending[r.index].fen, result: r }], depth);
    review.done++;
    renderProgress();
    // Results arrive out of order; the whole game is reclassified every so often
    if (performance.now() - lastPaint > 300) { lastPaint = performance.now(); recomputeAnalysis(); renderMoveList(); renderGraph(); }
  }, () => {
    if (S.review !== review) return;
    review.running = false;
    S.review = null;
    recomputeAnalysis();
    scheduleSave();
    toast(t('app.review.finished'));
    refresh();
  });
  refresh();
}

function stopReview() {
  if (S.review?.running) {
    S.review.running = false;
    S.review = null;
    stopEngine();
    scheduleSave(); // what was analyzed so far is saved
  }
}

// Each side's Elo to adjust the accuracy: the imported game's or the bot's
function ratings(game = S.game) {
  const h = game.headers;
  const eloOf = (color, header) => {
    const fromHeader = parseInt(h[header], 10);
    if (fromHeader > 0) return fromHeader;
    const side = game.sides[color];
    return side.type === 'bot' ? (side.bot.elo === 'max' ? 3200 : side.bot.elo) : NaN;
  };
  return { w: eloOf('w', 'WhiteElo'), b: eloOf('b', 'BlackElo') };
}

// Classifies every move with what is analyzed (Book, Miss, Great… depend on the neighbors)
function recomputeAnalysis() {
  S.results = analysisResults(S.game);
  S.analysis = S.results.some(Boolean)
    ? analyzeGame({ startFen: S.game.startFen, moves: mainMoves(), ratings: ratings() }, S.results, openingBook)
    : null;
}

// "About 40 s left" / "About 3 min left", once there is enough to estimate
function timeLeftText(R) {
  const elapsed = (performance.now() - R.started) / 1000;
  if (R.done < 3 || elapsed < 2) return '';
  const left = (elapsed / R.done) * (R.total - R.done);
  return left < 60 ? t('app.review.leftSeconds', { n: Math.max(5, Math.round(left / 5) * 5) }) : t('app.review.leftMinutes', { count: Math.round(left / 60) });
}

function renderProgress() {
  const el = $('reviewProgress'), R = S.review;
  if (!R?.running) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.querySelector('.bar').style.width = `${(R.done / R.total) * 100}%`;
  const left = timeLeftText(R);
  el.querySelector('.progress span').textContent = t('app.review.progress', { done: R.done, total: R.total }) + (left ? ` · ${left}` : '');
}

// "Analyze", "Analyze 3 new moves" only when there is something new, and "Game analyzed" as a
// state (not a disabled button) when everything is analyzed
function renderReviewButton() {
  const btn = $('btnReview');
  const depth = +$('reviewDepth').value;
  const pending = S.game.moves.length ? pendingAnalysis(S.game, depth).length : 0;
  const analyzedSome = S.results?.some(Boolean);
  const done = !pending && S.game.moves.length > 0;
  btn.hidden = done;
  $('analyzedState').classList.toggle('hidden', !done);
  btn.disabled = !S.game.moves.length || !!S.review?.running || !!S.batch;
  btn.dataset.state = done ? 'done' : analyzedSome ? 'partial' : 'none';
  btn.textContent = analyzedSome && pending ? t('app.review.analyzeNew', { count: pending }) : t('app.review.analyze');
}

function computeStats() {
  if (!S.analysis) return null;
  const st = { w: { counts: {} }, b: { counts: {} } };
  mainMoves().forEach((m, i) => {
    const inf = S.analysis.info[i];
    if (inf) st[m.color].counts[inf.cls] = (st[m.color].counts[inf.cls] || 0) + 1;
  });
  const timing = gameTimes();
  if (timing) {
    const ERR = ['inaccuracy', 'mistake', 'miss', 'blunder'];
    for (const c of ['w', 'b']) Object.assign(st[c], { spent: [], pressured: 0, pressuredErrors: 0 });
    mainMoves().forEach((m, i) => {
      const tm = timing.times[i];
      if (!tm) return;
      const s = st[m.color];
      if (tm.spent != null) s.spent.push(tm.spent);
      if (tm.pressure) {
        s.pressured++;
        if (ERR.includes(S.analysis.info[i]?.cls)) s.pressuredErrors++;
      }
    });
    for (const c of ['w', 'b']) st[c].avg = st[c].spent.length ? st[c].spent.reduce((a, b) => a + b, 0) / st[c].spent.length : null;
    st.timed = true;
  }
  st.w.accuracy = S.analysis.accuracy.w ?? null;
  st.b.accuracy = S.analysis.accuracy.b ?? null;
  return st;
}

function renderSummary() {
  const card = $('summaryCard');
  // The summary (accuracy and counts) only makes sense with the whole game analyzed
  if (!S.analysis || !isFullyAnalyzed(S.game) || S.review?.running || !S.fullSummary) return card.classList.add('hidden');
  const st = computeStats();
  card.classList.remove('hidden');
  const opening = S.analysis.opening;
  card.innerHTML = `
    ${opening ? `<div class="opening">${badge('book')} ${esc(openingName(opening))}</div>` : ''}
    <div class="summary-players">
      <div class="who">${esc(sideName(S.game, 'w'))}</div><div></div><div class="who">${esc(sideName(S.game, 'b'))}</div>
      <div class="acc-box white">${st.w.accuracy != null ? formatNumber(st.w.accuracy) : '–'}</div><div class="label">${esc(t('app.summary.accuracy'))}</div><div class="acc-box black">${st.b.accuracy != null ? formatNumber(st.b.accuracy) : '–'}</div>
    </div>
    <table class="summary-table">${CLASS_ORDER.map(cls => `
      <tr data-cls="${cls}"><td class="count">${st.w.counts[cls] || 0}</td>
      <td class="name">${badge(cls)} ${esc(CLASSES[cls].label)}</td>
      <td class="count">${st.b.counts[cls] || 0}</td></tr>`).join('')}
    ${st.timed ? `
      <tr class="time-row first" data-row="avg"><td class="count">${formatSpent(st.w.avg)}</td><td class="name">${icon('timer')}${esc(t('app.summary.avgTime'))}</td><td class="count">${formatSpent(st.b.avg)}</td></tr>
      <tr class="time-row" data-row="pressured"><td class="count">${st.w.pressured}</td><td class="name">${icon('timer')}${esc(t('app.summary.lowTimeMoves'))}</td><td class="count">${st.b.pressured}</td></tr>
      <tr class="time-row" data-row="pressuredErrors"><td class="count ${st.w.pressuredErrors ? 'bad' : ''}">${st.w.pressuredErrors}</td><td class="name">${icon('timer')}${esc(t('app.summary.lowTimeErrors'))}</td><td class="count ${st.b.pressuredErrors ? 'bad' : ''}">${st.b.pressuredErrors}</td></tr>` : ''}
    </table>
    <details class="cls-legend" id="clsLegend"${S.legendOpen ? ' open' : ''}>
      <summary>${esc(t('app.summary.legend'))}</summary>
      <dl>${CLASS_ORDER.map(cls => `<div data-cls="${cls}"><dt>${badge(cls)} ${esc(CLASSES[cls].label)}</dt><dd>${esc(CLASSES[cls].meaning)}</dd></div>`).join('')}</dl>
    </details>`;
}

function renderComment() {
  const card = $('commentCard');
  const i = S.ply - 1;
  const inf = !S.variation && i >= 0 && S.analysis?.info[i];
  if (!inf || keyReviewShown()) return card.classList.add('hidden');
  const m = mainMoves()[i], fenBefore = mainFen(i);
  const before = S.results[i]?.score, after = S.results[i + 1]?.score;
  let html = `<div class="title">${badge(inf.cls)} <span>${t('app.comment.title', { move: moveLabel(fenBefore, m.san), verb: esc(CLASSES[inf.cls].verb) })}</span>
    <span class="evals">${formatScore(before)} → ${formatScore(after)}</span></div>`;
  const change = evalChangeText(i);
  if (change) html += `<div class="eval-change">${esc(change)}</div>`;
  // With the game already decided, losing some advantage barely changes the odds: that is why a
  // weak move can come out "Excellent" or "Good". It is explained so it doesn't confuse.
  const moverCp = s => (s?.mate != null ? (s.win === m.color ? 10000 : -10000) : (m.color === 'w' ? s?.cp : -s?.cp));
  const cpBefore = moverCp(before), cpAfter = moverCp(after);
  if (['excellent', 'good'].includes(inf.cls) && Math.abs(cpBefore) >= 500 && cpBefore - cpAfter >= 50) {
    const lost = cpAfter <= -9000 ? t('app.comment.lostMate') : t('app.comment.lostPawns', { n: formatNumber((cpBefore - cpAfter) / 100) });
    html += `<div class="line">${esc(t(cpBefore > 0 ? 'app.comment.decidedWin' : 'app.comment.decidedLoss', { eval: formatScore(before), lost }))}</div>`;
  }
  // Why: concrete causes taken from the engine lines (undefended piece, mate, material…)
  const why = explainMove({ fenBefore, uci: m.uci, color: m.color, cls: inf.cls, before: S.results[i], after: S.results[i + 1] });
  if (why.good) html += `<div class="why good">${t('app.comment.goodWhy', { move: sanHtml(m.san), text: sanTextHtml(why.good) })}</div>`;
  if (why.bad) html += `<div class="why bad">${sanTextHtml(why.bad)}</div>`;
  if (inf.best && inf.best !== m.uci && inf.cls !== 'book') {
    const line = pvToSan(fenBefore, inf.bestPv || [inf.best], 10);
    const bestSan = sanHtml(line[0]?.san ?? inf.best);
    const showLine = `<button class="small" id="btnShowLine" data-icon-end="play">${esc(showLineLabel(why.betterKind))}</button>`;
    html += why.better
      ? `<div class="why better">${t('app.comment.bestWhy', { move: bestSan, text: sanTextHtml(why.better) })}</div>
        <div class="line">${showLine}</div>`
      : `<div class="detail">${t('app.comment.bestWas', { move: bestSan })}</div>
        <div class="line">${line.map(x => `${x.prefix} ${sanHtml(x.san)}`).join(' ')}
        ${showLine}</div>`;
  }
  html += arrowLegend(i);
  const tm = gameTimes()?.times[i];
  if (tm?.spent != null) {
    html += tm.pressure
      ? `<div class="clock-note ${tm.pressure}">${icon('timer')}${esc(t('app.clock.pressureNote', { pressure: pressureText(tm.pressure), clock: formatClock(tm.before), spent: formatSpent(tm.spent) }))}</div>`
      : `<div class="clock-note">${icon('timer')}${esc(t('app.clock.note', { spent: formatSpent(tm.spent), clock: formatClock(tm.clock) }))}</div>`;
  }
  card.innerHTML = html;
  card.classList.remove('hidden');
  $('btnShowLine')?.addEventListener('click', () => {
    S.ply = i;
    playLine((inf.bestPv || [inf.best]).slice(0, 10));
  });
}

// Arrows of an analyzed move (design.md §3.6): the best move in green and, after a mistake or a
// blunder, the reply that punishes it in red. During the review, your own mistake keeps the best
// move hidden until you retry it or ask for it.
function moveArrows(i) {
  const inf = S.analysis?.info[i];
  if (!inf) return [];
  const m = keyMoment();
  const hideBest = m?.ply === i && m.retry && S.keys.state === 'explained';
  const out = [];
  if (['inaccuracy', 'mistake', 'miss', 'blunder'].includes(inf.cls) && inf.best && !hideBest) out.push({ kind: 'best', uci: inf.best });
  const reply = S.results?.[i + 1]?.best;
  if (['mistake', 'blunder'].includes(inf.cls) && reply) out.push({ kind: 'threat', uci: reply });
  return out;
}

/** One-line legend when the board shows both kinds of arrow (green and red). */
const arrowLegend = i => (moveArrows(i).length > 1
  ? `<div class="arrow-legend"><span class="sw best"></span><span class="sw threat"></span>${esc(t('app.arrows.bestAndThreat'))}</div>`
  : '');

/** "You go from equal to losing (−10)", from the side of whoever moved; '' if the level did not change. */
function evalChangeText(i) {
  const m = mainMoves()[i];
  const before = S.results?.[i]?.score, after = S.results?.[i + 1]?.score;
  if (!m || !before || !after) return '';
  const from = evalLevel(before, m.color), to = evalLevel(after, m.color);
  if (from === to) return '';
  const yours = myColors(S.game);
  const who = !yours.length ? m.color : yours.includes(m.color) ? 'you' : 'theirs';
  return t(`app.comment.evalChange.${who}`, { from: evalLevelText(before, m.color), to: evalLevelText(after, m.color), score: formatEvalFor(after, m.color) });
}

/** "Show the fork", "Show the mate"… or "Show line" (design.md §7.7). */
const showLineLabel = kind => t(`app.keyReview.show.${kind && has(`app.keyReview.show.${kind}`) ? kind : 'line'}`);

// ---------------------------------------------------------------- Guided review of key moments
// design.md §5.3. The states live in review.js; here they are drawn. The review card takes the
// place of the comment; free navigation still works (the review waits: "You left the review").
// (functions, not constants: current() and the board use them from the start)
function keyMoment() { return S.keys ? Review.currentMoment(S.keys) : null; }
function keyHides() { return S.view === 'game' && Review.hidesEngine(S.keys); }
function keyReviewShown() { return !!S.keys && S.view === 'game' && !['left', 'end'].includes(S.keys.state); }

function gameMoments() {
  if (!S.analysis || !isFullyAnalyzed(S.game)) return null;
  return Review.keyMoments({ moves: mainMoves(), info: S.analysis.info, yours: myColors(S.game) });
}

// The board while retrying: the position before the mistake, the move being checked or the
// solution's arrow. null: the normal board (the game at S.ply).
function keyBoardState() {
  const r = S.keys, m = keyMoment();
  if (!m || S.view !== 'game' || !['searching', 'checking', 'wrong', 'right', 'solution'].includes(r.state)) return null;
  const prev = m.ply > 0 ? mainMoves()[m.ply - 1] : null;
  let fen = mainFen(m.ply), last = prev ? [prev.from, prev.to] : undefined;
  if (r.attempt) {
    const rec = applyMove(fen, r.attempt);
    if (rec) { fen = rec.fen; last = [rec.from, rec.to]; }
  }
  let shapes = [];
  if (r.state === 'solution') shapes = [{ orig: m.best.slice(0, 2), dest: m.best.slice(2, 4), brush: 'best' }];
  else if (['searching', 'wrong'].includes(r.state) && r.hints >= 2) shapes = [{ orig: m.best.slice(0, 2), brush: 'best' }];
  return { fen, last, shapes, movable: ['searching', 'wrong'].includes(r.state) ? m.color : null };
}

// Shows the moment on screen: the position after the move, with its symbol and arrows
function showMoment({ focus = true } = {}) {
  const m = keyMoment();
  S.variation = null;
  if (m) S.ply = m.ply + 1;
  S.live = {};
  refresh();
  if (focus) focusKeyReview();
}

// Keyboard users keep going with Enter or Tab: focus goes to the card's main button
function focusKeyReview() {
  requestAnimationFrame(() => {
    const card = $('keyReviewCard');
    if (card.classList.contains('hidden')) return;
    card.scrollIntoView({ block: 'nearest', behavior: motionReducedNow() ? 'auto' : 'smooth' });
    (card.querySelector('#keyReviewButtons button.primary') || card.querySelector('#keyReviewButtons button'))?.focus({ preventScroll: true });
  });
}

function startKeyReview() {
  const moments = gameMoments();
  if (!moments) return;
  S.keys = Review.startReview(moments, 'all');
  S.fullSummary = false;
  showMoment();
}

function exitKeyReview() {
  S.keys = null;
  refresh();
  $('btnKeyReview').focus({ preventScroll: true });
}

// The user went elsewhere in the game: the review waits
function keyLeave() {
  if (S.keys && !['left', 'end'].includes(S.keys.state)) S.keys = Review.leave(S.keys);
}

// A move while retrying: the engine's move is right at once; another one is checked by Stockfish
async function keyReviewMove(rec) {
  const m = keyMoment();
  const r = Review.tryMove(S.keys, rec.uci);
  S.keys = r;
  refresh();
  if (r.state !== 'checking') return focusKeyReview();
  let v;
  if (!engineFree()) v = { ok: false, text: t(S.batch ? 'app.practice.notEngineMoveBusy' : 'app.practice.notEngineMove') };
  else {
    clearTimeout(liveTimer);
    S.live = {};
    stopEngine();
    const res = await evalFen(rec.fen);
    v = Review.acceptMove({ color: m.color, target: S.results[m.ply]?.score, after: res?.score });
  }
  if (S.keys !== r) return; // left the review meanwhile
  S.keys = Review.verdict(r, v);
  refresh();
  focusKeyReview();
}

const keyButton = (act, label, { primary = false, iconName = null, iconEnd = null, title = null, disabled = false } = {}) =>
  `<button data-act="${act}"${primary ? ' class="primary"' : ''}${iconName ? ` data-icon="${iconName}"` : ''}${iconEnd ? ` data-icon-end="${iconEnd}"` : ''}${title ? ` title="${esc(title)}"` : ''}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;

// Texts of the moment on screen (explanation of the move, the best one and why)
function momentTexts(m) {
  const moves = mainMoves(), mv = moves[m.ply], fenBefore = mainFen(m.ply);
  const before = S.results[m.ply], after = S.results[m.ply + 1];
  const why = explainMove({ fenBefore, uci: mv.uci, color: m.color, cls: m.cls, before, after });
  const inf = S.analysis.info[m.ply];
  const pv = inf.bestPv || [inf.best];
  const bestSan = inf.best ? pvToSan(fenBefore, [inf.best])[0]?.san ?? inf.best : '';
  return { mv, fenBefore, why, inf, pv, bestSan, label: moveLabel(fenBefore, mv.san) };
}

function renderKeyReview() {
  const card = $('keyReviewCard');
  const on = !!S.keys && S.view === 'game';
  card.classList.toggle('hidden', !on);
  document.body.classList.toggle('key-reviewing', on);
  if (!on) return;
  const r = S.keys, m = keyMoment();
  const yours = myColors(S.game);
  $('keyReviewHeading').textContent = m ? t('app.keyReview.heading', { n: r.index + 1, total: r.list.length }) : t('app.keyReview.headingEnd');
  const mineChip = card.querySelector('[data-filter="mine"]');
  mineChip.textContent = t(yours.length ? 'app.keyReview.filter.mine' : 'app.keyReview.filter.mistakes');
  for (const b of card.querySelectorAll('[data-filter]')) {
    b.classList.toggle('active', b.dataset.filter === r.filter);
    b.setAttribute('aria-pressed', String(b.dataset.filter === r.filter));
  }
  let body = '', buttons = '';
  if (r.state === 'left') {
    body = `<p>${esc(t('app.keyReview.left'))}</p>`;
    buttons = keyButton('back', t('app.keyReview.back'), { primary: true, iconName: 'undo-2' });
  } else if (r.state === 'end') {
    const sc = Review.score(r);
    const text = !r.list.length ? t('app.keyReview.endNone')
      : sc.total ? t('app.keyReview.endFound', { found: sc.found, count: sc.total }) : t('app.keyReview.endPlain');
    body = `<p class="kr-end" data-icon="circle-check">${esc(text)}</p>`;
    const canPractice = r.moments.some(x => x.retry) && yours.length > 0;
    buttons = (r.list.length ? keyButton('repeat', t('app.keyReview.repeat'), { iconName: 'rotate-ccw' }) : '')
      + (canPractice ? keyButton('practice', t('app.keyReview.practice'), { primary: true, iconName: 'play', title: t('app.keyReview.practiceTip') }) : '')
      + keyButton('exit', t('app.keyReview.backToGame'), { primary: !canPractice });
  } else {
    const x = momentTexts(m);
    const who = m.mine === true ? 'mine' : m.mine === false ? 'theirs' : m.color;
    const title = `<div class="title">${badge(m.cls)} <span>${t(`app.keyReview.played.${who}`, { move: x.label, noun: esc(t(`app.keyReview.noun.${m.cls}`)) })}</span></div>`;
    const change = evalChangeText(m.ply);
    const changeLine = change ? `<div class="eval-change">${esc(change)}</div>` : '';
    const better = x.why.better ? sanTextHtml(x.why.better) : null;
    if (r.state === 'explained') {
      body = title + changeLine;
      if (m.kind === 'great') {
        body += `<div class="why good">${x.why.good
          ? t('app.comment.goodWhy', { move: sanHtml(x.mv.san), text: sanTextHtml(x.why.good) })
          : esc(t(`app.keyReview.greatWhy.${m.cls}`))}</div>`;
        buttons = keyButton('line', showLineLabel(x.why.goodKind), { iconEnd: 'play' });
      } else if (m.retry) {
        if (x.why.bad) body += `<div class="why bad">${sanTextHtml(x.why.bad)}</div>`;
        buttons = keyButton('retry', t('app.keyReview.retry'), { primary: true, iconName: 'undo-2', title: t('app.keyReview.retryTip') })
          + keyButton('best', t('app.keyReview.showBest'));
      } else {
        if (x.bestSan) {
          body += `<div class="why better">${better
            ? t('app.keyReview.shouldHaveWhy', { move: sanHtml(x.bestSan), text: better })
            : t('app.keyReview.shouldHave', { move: sanHtml(x.bestSan) })}</div>`;
        }
        if (m.missedBy != null) {
          const reply = mainMoves()[m.missedBy];
          const replyLabel = moveLabel(mainFen(m.missedBy), reply.san);
          body += `<div class="kr-missed">${t(m.mine === false ? 'app.keyReview.notPunished' : 'app.keyReview.notPunishedSide', { move: replyLabel })}
            <button class="link-button" data-act="jump">${esc(t('app.keyReview.seeReply'))}</button></div>`;
        }
        if (x.bestSan) buttons = keyButton('line', showLineLabel(x.why.betterKind), { iconEnd: 'play' });
      }
      body += arrowLegend(m.ply);
      buttons += keyButton('next', t('app.keyReview.next'), { primary: !m.retry, iconEnd: 'chevron-right', title: t('app.keyReview.nextTip') });
    } else if (['searching', 'wrong', 'checking'].includes(r.state)) {
      body = `<p class="kr-task">${kingIcon(colorName(m.color))}<span>${esc(t(`app.keyReview.find.${m.color}`))}</span></p>`;
      if (r.state === 'checking') body += `<p class="kr-checking">${esc(t('app.keyReview.checking'))}</p>`;
      if (r.state === 'wrong') body += `<p class="kr-wrong" data-icon="circle-x">${esc(t('app.keyReview.wrong'))}${r.why ? ` <span class="detail">${esc(r.why)}</span>` : ''}</p>`;
      if (r.hints >= 1) {
        const before = S.results[m.ply];
        const kind = kindOf(x.why.betterKind, before?.score, m.color);
        const n = before?.score?.mate != null ? Math.abs(before.score.mate) : null;
        body += `<p class="kr-hint" data-icon="lightbulb">${esc(kind ? KINDS[kind].hint(n) : t('app.keyReview.hintGeneric'))}</p>`;
        if (r.hints >= 2) body += `<p class="kr-hint">${t('app.practice.pieceHint', { square: esc(m.best.slice(0, 2)) })}</p>`;
      }
      const busy = r.state === 'checking';
      buttons = keyButton('hint', t('app.keyReview.hint'), { iconName: 'lightbulb', disabled: busy || r.hints >= 2 })
        + keyButton('best', t('app.keyReview.showBest'), { disabled: busy })
        + keyButton('next', t('app.keyReview.skip'), { iconEnd: 'chevron-right', disabled: busy });
    } else if (r.state === 'right') {
      const same = r.attempt === m.best;
      body = `<p class="kr-right" data-icon="circle-check"><strong>${esc(t('app.keyReview.right'))}</strong></p>`;
      if (!same) body = `<p class="kr-right" data-icon="circle-check">${t('app.keyReview.rightOther', { move: sanHtml(x.bestSan) })}</p>`;
      if (better) body += `<div class="why better">${t('app.keyReview.betterWhy', { move: sanHtml(x.bestSan), text: better })}</div>`;
      buttons = keyButton('next', t('app.keyReview.next'), { primary: true, iconEnd: 'chevron-right', title: t('app.keyReview.nextTip') });
    } else if (r.state === 'solution') {
      body = title + `<div class="why better">${better
        ? t('app.keyReview.solutionWhy', { move: sanHtml(x.bestSan), text: better })
        : t('app.keyReview.solution', { move: sanHtml(x.bestSan) })}</div>`;
      buttons = keyButton('next', t('app.keyReview.next'), { primary: true, iconEnd: 'chevron-right', title: t('app.keyReview.nextTip') });
    }
  }
  $('keyReviewBody').innerHTML = body;
  $('keyReviewButtons').innerHTML = buttons;
}

async function practiceKeyMistakes() {
  await saveNow();
  S.keys = null;
  practiceGame(S.game.id);
}

$('keyReviewCard').addEventListener('click', e => {
  const chip = e.target.closest('[data-filter]');
  if (chip) {
    S.keys = Review.setFilter(S.keys, chip.dataset.filter);
    return showMoment({ focus: false });
  }
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled || !S.keys) return;
  const m = keyMoment();
  switch (b.dataset.act) {
    case 'retry': S.keys = Review.retry(S.keys); return showMoment();
    case 'best': S.keys = Review.showBest(S.keys); return showMoment();
    case 'hint': S.keys = Review.hint(S.keys); refresh(); return focusKeyReview();
    case 'next': S.keys = Review.next(S.keys); return showMoment();
    case 'jump': S.keys = Review.jump(S.keys, m.missedBy); return showMoment();
    case 'back': S.keys = Review.back(S.keys); return showMoment();
    case 'repeat': S.keys = Review.repeat(S.keys); return showMoment();
    case 'practice': return practiceKeyMistakes();
    case 'exit': return exitKeyReview();
    case 'line': {
      // Great move: the line it starts; opponent's mistake: what they should have played
      const pv = m.kind === 'great' ? [mainMoves()[m.ply].uci, ...(S.results[m.ply + 1]?.pv || [])] : (S.analysis.info[m.ply].bestPv || [m.best]);
      S.variation = null;
      S.ply = m.ply;
      return playLine(pv.slice(0, 10));
    }
    default:
  }
});
$('btnKeyExit').onclick = exitKeyReview;

// Compact summary (design.md §5.2): in the place of "Analyze" once the whole game is analyzed
const keySummaryShown = () => !!S.analysis && S.game.moves.length > 0 && isFullyAnalyzed(S.game) && !S.review?.running;

/** A game against a bot that is over (it can be played again from the players card). */
const botGameOver = () => hasBot() && hasHuman() && !!S.game.result && canOverwrite(S.game);

function renderKeySummary() {
  const box = $('keySummary');
  const show = keySummaryShown();
  box.classList.toggle('hidden', !show);
  // One main button: "Review key moments", or "Play again" after a game against a bot
  $('btnImport').classList.toggle('primary', !show && !botGameOver());
  if (!show) return;
  const yours = myColors(S.game);
  const moments = gameMoments() || [];
  const c = Review.momentCounts(moments, yours);
  const acc = S.analysis.accuracy;
  $('keyAcc').innerHTML = `<span class="label">${esc(t('app.summary.accuracy'))}</span>` + ['w', 'b'].map(col => `<span class="key-acc-side">${kingIcon(colorName(col))}<span class="who">${esc(sideName(S.game, col))}</span><strong class="acc-box ${colorName(col)}">${acc[col] != null ? formatNumber(acc[col]) : '–'}</strong></span>`).join('');
  const opening = S.analysis.opening;
  $('keyOpening').classList.toggle('hidden', !opening);
  $('keyOpening').innerHTML = opening ? `${badge('book')} ${esc(openingName(opening))}` : '';
  const btn = $('btnKeyReview');
  btn.hidden = !c.total;
  btn.textContent = t('app.keyReview.button', { count: c.total });
  $('keyBreakdown').textContent = !c.total ? t('app.keyReview.none')
    : c.mine != null ? t('app.keyReview.breakdownMine', { mine: c.mine, theirs: c.theirs, great: c.great })
      : t('app.keyReview.breakdownColors', { w: c.mistakes.w, b: c.mistakes.b, great: c.great });
  const full = $('btnFullSummary');
  full.textContent = t(S.fullSummary ? 'app.keyReview.hideFull' : 'app.keyReview.seeFull');
  full.setAttribute('aria-expanded', String(S.fullSummary));
}
$('btnKeyReview').onclick = startKeyReview;
$('btnFullSummary').onclick = () => {
  S.fullSummary = !S.fullSummary;
  renderSummary();
  renderKeySummary();
  if (S.fullSummary) $('summaryCard').scrollIntoView({ block: 'nearest', behavior: motionReducedNow() ? 'auto' : 'smooth' });
};

// Hint against a bot, in steps with text (like Practice's): what to look for, which piece, the move
function renderBotHint() {
  const el = $('botHintText');
  const step = S.bot.hint || 0;
  const show = step > 0 && S.view === 'game' && playingBot() && atEnd();
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const fen = current().fen;
  const line = S.live.fen === fen ? S.live.lines[0] : null;
  const u = line?.pv?.[0];
  if (!u) { el.textContent = t('app.botHint.thinking'); return; }
  const color = turnOf(fen);
  if (step === 1) {
    const kind = kindOf(bestMoveKind({ fenBefore: fen, uci: u, pv: line.pv, color, score: line.score }), line.score, color);
    const n = line.score?.mate != null ? Math.abs(line.score.mate) : null;
    el.textContent = kind ? KINDS[kind].hint(n) : t('app.keyReview.hintGeneric');
  } else if (step === 2) el.innerHTML = t('app.botHint.piece', { square: esc(u.slice(0, 2)) });
  else el.innerHTML = t('app.botHint.move', { move: sanHtml(pvToSan(fen, [u])[0]?.san ?? u) });
}

function renderGraph() {
  const card = $('graphCard');
  const n = S.game.moves.length;
  if (!S.results?.some(Boolean) || !n) return card.classList.add('hidden');
  card.classList.remove('hidden');
  const svg = $('graph');
  const W = svg.clientWidth || 420, H = 100;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = i => (i / n) * W;
  const y = i => (1 - winPct(S.results[i]?.score) / 100) * H;
  const pts = [];
  for (let i = 0; i <= n && S.results[i]; i++) pts.push(`${x(i).toFixed(1)},${y(i).toFixed(1)}`);
  const lastX = x(Math.max(0, pts.length - 1)).toFixed(1);
  const area = pts.length ? `<path d="M0,${H} L${pts.join(' L')} L${lastX},${H} Z" style="fill:var(--graph-white)"/>` : '';
  let marks = '';
  S.analysis?.info.forEach((inf, i) => {
    if (inf && ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(inf.cls)) {
      marks += `<circle cx="${x(i + 1)}" cy="${y(i + 1)}" r="3.5" style="fill:var(--cls-${inf.cls});stroke:var(--cls-outline)" stroke-width="1"/>`;
    }
  });
  const cur = S.variation ? S.variation.basePly : S.ply;
  svg.innerHTML = `
    <rect width="${W}" height="${H}" style="fill:var(--graph-black)"/>
    ${area}
    <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" style="stroke:var(--control-border)" stroke-dasharray="3 3" stroke-width="1"/>
    <line x1="${x(cur)}" y1="0" x2="${x(cur)}" y2="${H}" style="stroke:var(--accent-text)" stroke-width="2"/>
    ${marks}`;
}

// ---------------------------------------------------------------- Clocks
// Times of the open game: { tc, times, first } or null if it has no clock.
const timesCache = new WeakMap();
function gameTimes() {
  const g = S.game;
  if (timesCache.has(g.moves)) return timesCache.get(g.moves);
  const clocks = gameClocks(g);
  const tc = parseTimeControl(g.headers.TimeControl);
  const first = turnOf(g.startFen);
  const times = clocks.length && !tc?.daily ? { tc, times: moveTimes(clocks, tc, first), first } : null;
  timesCache.set(g.moves, times);
  return times;
}

// ---------------------------------------------------------------- Move list
function moveRows(moves, startFen, activeIdx, cellAttrs, timing = null) {
  if (!moves.length) return '';
  let num = +startFen.split(' ')[5] || 1;
  let html = '';
  // Time used column: one bar per move, proportional to the longest one
  const max = timing ? Math.max(1, ...timing.times.map(tm => tm?.spent || 0)) : 0;
  const bar = (i, color) => {
    const tm = timing.times[i];
    if (!tm || tm.spent == null) return `<div class="t ${color}"></div>`;
    const tip = t('app.clock.tip', { spent: formatSpent(tm.spent), clock: formatClock(tm.clock) })
      + (tm.pressure ? ` (${pressureText(tm.pressure)})` : '');
    return `<div class="t ${color} ${tm.pressure || ''}" title="${esc(tip)}"><span class="bar" style="width:${Math.max(3, (tm.spent / max) * 100).toFixed(0)}%"></span><span class="sec">${formatSpent(tm.spent)}</span></div>`;
  };
  let rowStart = 0;
  moves.forEach((m, i) => {
    if (m.color === 'w') { html += `<div class="num">${num}.</div>`; rowStart = i; }
    else if (i === 0) { html += `<div class="num">${num}.</div><div class="move">…</div>`; rowStart = -1; }
    const inf = S.analysis?.info[i];
    const showBadge = inf && ['brilliant', 'great', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(inf.cls);
    html += `<div class="move ${i === activeIdx ? 'active' : ''}" data-san="${esc(m.san)}" ${cellAttrs(i)}${i === activeIdx ? ' aria-current="true"' : ''}><span>${sanHtml(m.san)}</span>${showBadge ? badge(inf.cls) : ''}</div>`;
    const rowEnds = m.color === 'b' || i === moves.length - 1;
    if (timing && rowEnds) {
      if (m.color === 'w') html += '<div class="move filler"></div>';
      html += `<div class="times">${rowStart >= 0 ? bar(rowStart, 'w') : '<div class="t w"></div>'}${m.color === 'b' ? bar(i, 'b') : '<div class="t b"></div>'}</div>`;
    }
    if (m.color === 'b') num++;
  });
  return html;
}

function scrollActive(list) {
  const a = list.querySelector('.move.active');
  if (a) list.scrollTop = a.offsetTop - list.clientHeight / 2;
}

function renderMoveList() {
  const g = S.game, el = $('moveList');
  const title = $('gameTitle');
  title.placeholder = defaultTitle(g);
  if (document.activeElement !== title) title.value = g.title || defaultTitle(g);
  const timing = gameTimes();
  el.classList.toggle('timed', !!timing);
  if (!g.moves.length) {
    const html = hasBot() ? emptyState('app.moves.emptyTitle', 'app.moves.emptyBot')
      : emptyState('app.moves.emptyTitle', 'app.moves.empty', S.history.list.length
      ? { act: 'history', label: t('app.moves.emptyButton'), icon: 'history' }
      : { act: 'import', label: t('app.history.emptyButton'), icon: 'download' });
    // Drawn again only when it changes: the live engine redraws often, and a button replaced
    // between pressing and releasing the mouse would never get the click
    if (el.dataset.empty !== html) { el.innerHTML = html; el.dataset.empty = html; }
    return;
  }
  delete el.dataset.empty;
  const active = S.variation ? -1 : S.ply - 1;
  const hadFocus = el.contains(document.activeElement);
  // One tab stop: the move on the board (or the first one); the arrow keys walk the list
  const stop = Math.max(0, active);
  el.innerHTML = moveRows(mainMoves(), g.startFen, active, i => `data-ply="${i + 1}" role="button" tabindex="${i === stop ? 0 : -1}"`, timing) +
    (g.result ? `<div class="result-row">${g.result.result}</div>` : '');
  scrollActive(el);
  if (hadFocus) el.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
}

function renderVariation() {
  const el = $('variation'), v = S.variation;
  if (!v) return el.classList.add('hidden');
  el.classList.remove('hidden');
  let num = +mainFen(v.basePly).split(' ')[5];
  el.innerHTML = `<span class="label">${esc(t('app.moves.variation'))}</span>` + v.moves.map((m, i) => {
    const prefix = m.color === 'w' ? `${num}. ` : (i === 0 ? `${num}… ` : '');
    if (m.color === 'b') num++;
    return `<span class="num">${prefix}</span><span class="mv ${i === v.ply - 1 ? 'active' : ''}" data-vply="${i + 1}">${sanHtml(m.san)}</span>`;
  }).join(' ') + `<button class="tertiary small" id="btnExitVar" data-icon="x">${esc(t('app.moves.backToGame'))}</button>`;
}

// Mode notice with its way out (design.md §5.2): exploring a variation, or looking at an earlier
// position of a game that goes on (a move there would replace the rest)
function renderModeNotice() {
  const el = $('modeNotice');
  let mode = null;
  if (S.variation) mode = 'variation';
  else if (!atEnd() && canOverwrite(S.game) && !S.game.result && S.game.moves.length) mode = 'earlier';
  el.classList.toggle('hidden', !mode);
  el.dataset.mode = mode || '';
  if (!mode) return;
  if (mode === 'variation') {
    $('modeNoticeText').textContent = t('app.mode.variation');
    $('btnModeNotice').textContent = t('app.moves.backToGame');
  } else {
    const ply = S.ply;
    $('modeNoticeText').innerHTML = ply ? t('app.mode.earlier', { move: moveLabel(mainFen(ply - 1), mainMoves()[ply - 1].san) }) : esc(t('app.mode.start'));
    $('btnModeNotice').textContent = t('app.mode.goToEnd');
  }
}

function leaveVariation() {
  if (!S.variation) return;
  const base = S.variation.basePly;
  S.variation = null;
  S.ply = base;
  refresh();
  maybeBotMove();
}

function renderTags() {
  const st = S.analysis && isFullyAnalyzed(S.game) ? computeStats() : null;
  const r = ratings();
  const timing = gameTimes();
  const ply = S.variation ? S.variation.basePly : S.ply;
  const clocks = timing && clocksAt(timing.times, timing.tc, ply, timing.first);
  const limits = timing && pressureLimits(timing.tc);
  const toMove = turnOf(mainFen(ply));
  const clock = color => {
    if (!clocks || clocks[color] == null) return '';
    const sec = clocks[color];
    const level = sec <= limits.critical ? 'critical' : sec <= limits.low ? 'low' : '';
    return `<span class="clock ${level} ${color === toMove ? 'running' : ''}" title="${esc(t('app.clock.here'))}">${formatClock(sec)}</span>`;
  };
  const tag = color => {
    const side = sideOf(color);
    const name = side.type === 'bot' ? side.bot.name : sideName(S.game, color);
    const rating = side.type === 'bot' ? `${eloLabel(side.bot.elo)} · ${levelText(side.bot.elo)}` : Number.isFinite(r[color]) ? r[color] : null;
    const acc = st?.[color].accuracy;
    return `${kingIcon(colorName(color))}${side.type === 'bot' ? avatarIcon(side.bot) : ''}${esc(name)}${rating ? ` <span class="rating">(${esc(rating)})</span>` : ''}<span class="tag-right">${acc != null ? `<span class="acc">${esc(t('app.moves.accuracy', { value: formatNumber(acc) }))}</span>` : ''}${clock(color)}</span>`;
  };
  const [top, bottom] = S.orientation === 'white' ? ['b', 'w'] : ['w', 'b'];
  $('tagTop').innerHTML = tag(top);
  $('tagBottom').innerHTML = tag(bottom);
}

// ---------------------------------------------------------------- Opening and creating games
// Puts a game on screen. ply: position to show first (by default, the end).
function setGame(game, { ply = game.moves.length, orientation = null } = {}) {
  stopReview();
  S.bot.token++;
  S.bot.thinking = false;
  S.bot.hint = false;
  S.bot.paused = false;
  S.game = game;
  S.ply = ply;
  S.variation = null;
  S.live = {};
  S.keys = null;
  S.fullSummary = false;
  const humans = ['w', 'b'].filter(c => !isBot(c));
  S.orientation = orientation || (game.mine ? colorName(game.mine) : humans.length === 1 ? colorName(humans[0]) : S.orientation);
  // Playing a bot, the engine starts off so you don't see the solution
  S.engineOn = $('engineToggle').checked = !(hasBot() && hasHuman());
  // If it was already analyzed, the selector takes that depth (otherwise "analyze new moves" would ask for everything again)
  const depths = Object.values(game.analysis.positions).map(p => p.depth);
  const select = $('reviewDepth');
  select.value = depths.length && [...select.options].some(o => +o.value === Math.max(...depths)) ? String(Math.max(...depths)) : String(settings.analysisDepth);
  recomputeAnalysis();
  switchView('game');
  refresh();
  renderHistory();
  maybeBotMove();
}

function startNewGame() {
  if (!S.edit) return;
  const fen = editFen();
  const problems = positionProblems(fen);
  if (problems.length) return toast(problems[0], 5000);
  const sides = { w: sideFromValue($('newSideW').value), b: sideFromValue($('newSideB').value) };
  const source = fen !== START_FEN ? 'custom' : sides.w.type === 'bot' || sides.b.type === 'bot' ? 'bot' : 'manual';
  engine.newGame();
  setGame(createGame({ sides, source, startFen: fen }), { orientation: sides.w.type === 'bot' && sides.b.type !== 'bot' ? 'black' : 'white' });
  scheduleSave();
}

// PGN or FEN → imported game. If it was already in the history (same link), opens that one.
async function importPgn(pgn, { orientation = null } = {}) {
  let game = gameFromPgn(pgn);
  if (orientation) game = { ...game, mine: orientation === 'black' ? 'b' : 'w' };
  const key = importKey(game);
  // (the ones saved before the key existed only have the link, which is the key when there is one)
  const existing = (await fetchHistory()).find(e => e.key === key || (e.link && e.link === key));
  if (existing) {
    await openSaved(existing.id, { orientation });
    toast(t('app.import.alreadyInHistory'));
    return false;
  }
  setGame(game, { ply: 0, orientation: orientation || 'white' });
  scheduleSave();
  return true;
}

function buildPgn() {
  const g = S.game;
  const c = new Chess(g.startFen);
  for (const [k, v] of Object.entries(g.headers)) if (v != null) c.setHeader(k, String(v));
  for (const color of ['w', 'b']) {
    const header = color === 'w' ? 'White' : 'Black';
    if (!g.headers[header]) c.setHeader(header, sideName(g, color));
  }
  for (const m of g.moves) c.move(uciToObj(m.uci));
  return c.pgn();
}

// ---------------------------------------------------------------- Automatic saving and history
let saveTimer = null;

// Only what is worth it is saved: games with moves, imported ones or from a position of your own
const worthSaving = g => g.moves.length > 0 || g.source === 'import' || g.startFen !== START_FEN;

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}

async function saveNow() {
  clearTimeout(saveTimer);
  const g = S.game;
  if (!worthSaving(g)) return;
  const full = isFullyAnalyzed(g) && S.analysis;
  const record = withSummary(g, { accuracy: full ? S.analysis.accuracy : null, opening: S.analysis?.opening ?? null });
  try {
    const r = await fetch(`/api/games/${g.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record) });
    if (!r.ok) throw await responseError(r);
    if (S.history.open || !S.history.list.length) refreshHistory(); // the first game ends "Start here"
  } catch (err) {
    showError(t('app.errors.saveGame', { error: err.message }));
  }
}

async function fetchHistory() {
  try {
    const r = await fetch('/api/games');
    S.history.list = r.ok ? await r.json() : [];
  } catch {
    S.history.list = [];
  }
  S.history.loaded = true;
  renderStartHere();
  if (!S.game.moves.length) renderMoveList(); // its empty state offers the history only when there are games
  return S.history.list;
}

// ---------------------------------------------------------------- First run and one-time notices
// docs/redesign-plan.md, Phase 6. No card tutorial: "Start here" while there is no game at all,
// "What's new" once after an update, and one tip per session for what cannot be seen on screen.

/** The empty board of free analysis: nothing played, imported or set up, and no bot. */
const blankBoard = () => !worthSaving(S.game) && !hasBot();

function renderStartHere() {
  const on = S.history.loaded && !S.history.list.length && blankBoard();
  $('startHere').classList.toggle('hidden', !on);
  document.body.classList.toggle('first-run', on); // the analysis and moves cards wait (app.css)
}

/** "Play a bot": the Play tab with a bot against you, ready to start. */
function startWithBot() {
  if (S.setup.w === 'human' && S.setup.b === 'human') S.setup.b = 'bot:3';
  switchView('new');
  $('btnStart').scrollIntoView({ block: 'nearest' });
  $('btnStart').focus();
}

/** "Set up a position": the Play tab, on the first piece of the palette. */
function startWithSetup() {
  switchView('new');
  $('paletteW').querySelector('button')?.focus();
}

/**
 * "What's new": decided when the version is known. The version is written down as seen as soon as
 * the card is on screen (in the Game tab), so it appears once; it can be closed at any time.
 */
function checkWhatsNew(version) {
  if (!version || stored.seenVersion === version) return;
  S.whatsNew = whatsNewVersion(stored.seenVersion, version, Object.keys(lookup('news.notes', 'en') || {}));
  if (!S.whatsNew) setSetting('seenVersion', version); // a small fix: nothing to tell
  renderWhatsNew();
}

function renderWhatsNew() {
  const v = S.whatsNew;
  $('whatsNew').classList.toggle('hidden', !v);
  if (!v) return;
  $('whatsNewTitle').textContent = t('news.title', { version: v });
  const notes = lookup('news.notes')?.[v] ?? lookup('news.notes', 'en')?.[v] ?? [];
  $('whatsNewList').innerHTML = notes.map(n => `<li>${esc(n)}</li>`).join('');
  if (S.view === 'game' && status?.version && stored.seenVersion !== status.version) setSetting('seenVersion', status.version);
}

function closeWhatsNew() {
  const hadFocus = $('whatsNew').contains(document.activeElement);
  S.whatsNew = null;
  renderWhatsNew();
  if (hadFocus) ($('startHere').classList.contains('hidden') ? $('btnHistory') : $('btnStartImport')).focus();
}

// One-time tips (onboarding.js TIPS): at most one per session, shown in the Game tab when it is
// useful, and gone for good when closed or when the user does what it explains.
let tipNow = null, tipShown = false;

function renderTip() {
  const fits = S.view === 'game' && !S.edit && !playingBot() && !keyReviewShown() && !S.review?.running;
  if (fits && !tipNow && !tipShown) {
    tipNow = nextTip(settings, { moves: S.game.moves.length, chart: !$('graphCard').classList.contains('hidden') });
    if (tipNow) tipShown = true;
  }
  $('tipLine').classList.toggle('hidden', !(fits && tipNow));
  $('tipLine').dataset.tip = tipNow || '';
  if (tipNow) $('tipText').textContent = t(`app.tips.${tipNow}`);
}

/** The tip was read (closed) or what it explains was done: it does not come back. */
function tipSeen(id) {
  const flag = tipFlag(id);
  if (flag && !settings[flag]) setSetting(flag, true);
  if (tipNow !== id) return;
  const hadFocus = $('tipLine').contains(document.activeElement);
  tipNow = null;
  renderTip();
  if (hadFocus) $('moveList').querySelector('[tabindex="0"]')?.focus();
}

async function refreshHistory() {
  await fetchHistory();
  renderHistory();
}

async function openSaved(id, { orientation = null } = {}) {
  try {
    const r = await fetch(`/api/games/${id}`);
    if (!r.ok) throw await responseError(r);
    const game = parseGame(await r.json());
    setGame(game, { ply: game.source === 'import' ? 0 : game.moves.length, orientation });
    toggleHistory(false);
  } catch (err) {
    showError(t('app.errors.openGame', { error: err.message }));
  }
}

// Player name stored in a history summary: null is the user. Summaries saved by 1.8.x (Spanish
// only) wrote the user as the Spanish "you", a bot at full strength with the Spanish "max" label,
// and their automatic titles in Spanish: those texts are read from the Spanish catalog.
const legacy = key => t(key, {}, 'es');
function historyPlayer(name) {
  if (name == null || name === legacy('common.you')) return t('common.you');
  for (const lang of LANGUAGES) {
    const max = `(${t('chess.bot.max', {}, lang)})`;
    if (name.endsWith(max)) return `${name.slice(0, -max.length)}(${t('chess.bot.max')})`;
  }
  return name;
}

// Title shown for a history entry: the user's own title, or one built from the players (also when
// a 1.8.x summary stored its automatic title: "<white> vs <black>" or the Spanish "custom position")
function historyTitle(e) {
  const automatic = !e.title || e.title === `${e.white} vs ${e.black}` || e.title === legacy('chess.game.customPosition');
  if (!automatic) return e.title;
  if (e.source === 'custom' && !e.moves) return t('chess.game.customPosition');
  return t('chess.game.versus', { white: historyPlayer(e.white), black: historyPlayer(e.black) });
}

// Deleting acts at once: the game goes to the trash for 30 days and the notice offers Undo
async function deleteSaved(id) {
  const entry = S.history.list.find(e => e.id === id);
  const title = entry ? historyTitle(entry) : '';
  // Where the keyboard focus goes after the row disappears: the next game, or the search box
  const rows = [...$('historyList').querySelectorAll('.history-item')];
  const at = rows.findIndex(r => r.dataset.id === id);
  const nextId = (rows[at + 1] || rows[at - 1])?.dataset.id;
  try {
    const r = await fetch(`/api/games/${id}`, { method: 'DELETE' });
    if (!r.ok) throw await responseError(r);
  } catch (err) {
    showError(t('app.errors.deleteGame', { error: err.message }));
    return;
  }
  let replacement = null;
  if (id === S.game.id) { // the open one stays on screen as a new game
    clearTimeout(saveTimer);
    S.game = { ...S.game, id: createGame().id };
    replacement = S.game.id;
  }
  S.history.list = S.history.list.filter(e => e.id !== id);
  renderHistory();
  const next = nextId && [...$('historyList').querySelectorAll('.history-item')].find(r => r.dataset.id === nextId);
  if (S.history.open) (next?.querySelector('.h-open') || $('historySearch')).focus();
  toast(t('app.history.deleted', { title }), 8000, { label: t('common.undo'), undo: true, run: () => restoreSaved(id, replacement) });
  refreshHistory();
}

// Undo of a deletion: the game comes back from the trash (and, if it was open, it is that game again)
async function restoreSaved(id, replacement) {
  try {
    const r = await fetch(`/api/games/${id}/restore`, { method: 'POST' });
    if (!r.ok) throw await responseError(r);
  } catch (err) {
    showError(t('app.errors.restoreGame', { error: err.message }));
    return;
  }
  if (replacement && S.game.id === replacement) {
    const savedMeanwhile = S.history.list.some(e => e.id === replacement);
    S.game = { ...S.game, id };
    if (savedMeanwhile) {
      await fetch(`/api/games/${replacement}`, { method: 'DELETE' }); // it was the same game under a new name
      saveNow();
    }
  }
  toast(t('app.history.restored'));
  await refreshHistory();
}

// Renames the open game (empty = automatic name)
function renameCurrent(text) {
  const title = text.trim() === defaultTitle(S.game) ? '' : text;
  if ((S.game.title || '') === title.trim()) return;
  S.game = setTitle(S.game, title);
  renderMoveList();
  saveNow();
}

// Renames a history game without opening it
async function renameSaved(id, text) {
  if (id === S.game.id) return renameCurrent(text);
  try {
    const r = await fetch(`/api/games/${id}`);
    if (!r.ok) throw await responseError(r);
    const data = await r.json();
    const game = setTitle(parseGame(data), text.trim() === defaultTitle(parseGame(data)) ? '' : text);
    const record = withSummary(game, { accuracy: data.summary?.accuracy, opening: data.summary?.opening });
    const w = await fetch(`/api/games/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record) });
    if (!w.ok) throw await responseError(w);
  } catch (err) {
    showError(t('app.errors.rename', { error: err.message }));
  }
  refreshHistory();
}

// Turns the title of a history entry into a text field
function startHistoryRename(item) {
  const el = item.querySelector('.h-title');
  if (!el || el.querySelector('input')) return;
  const entry = S.history.list.find(e => e.id === item.dataset.id);
  const shown = entry ? historyTitle(entry) : '';
  el.innerHTML = '<input class="h-rename" maxlength="120" spellcheck="false">';
  const input = el.querySelector('input');
  input.value = shown;
  input.setAttribute('aria-label', t('app.history.renameLabel', { title: shown }));
  input.focus();
  input.select();
  let done = false;
  const finish = save => {
    if (done) return;
    done = true;
    if (save && input.value.trim() && input.value !== shown) renameSaved(item.dataset.id, input.value);
    else renderHistory();
  };
  input.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  };
  input.onblur = () => finish(true);
  input.onclick = e => e.stopPropagation();
}

// The side the user played in a history entry: the one marked as theirs, the side that is "you"
// (null name) in their own games, or the one with their chess.com / Lichess name
function historySide(e) {
  if (e.mine) return e.mine;
  if (e.white == null && e.black != null) return 'w';
  if (e.black == null && e.white != null) return 'b';
  for (const name of [storageGet('user-chesscom'), storageGet('user-lichess')].filter(Boolean).map(n => n.toLowerCase())) {
    if (e.white?.toLowerCase() === name) return 'w';
    if (e.black?.toLowerCase() === name) return 'b';
  }
  return null;
}

/** "Win" / "Loss" / "Draw" from the user's side, with an icon; "White wins" if the side is unknown. */
function historyResult(e) {
  if (!e.result) return '';
  const side = historySide(e);
  if (!side) return `<span class="h-result">${esc(resultText(e.result))}</span>`;
  const outcome = e.result === '1/2-1/2' ? 'draw' : (e.result === '1-0') === (side === 'w') ? 'win' : 'loss';
  const ICON = { win: 'circle-check', loss: 'circle-x', draw: 'circle-minus' };
  return `<span class="h-result ${outcome}" data-icon="${ICON[outcome]}" data-outcome="${outcome}">${esc(t(`app.import.result.${outcome}`))}</span>`;
}

function renderHistory() {
  if (!S.history.open) return;
  const q = S.history.filter.trim().toLowerCase();
  const items = S.history.list.filter(e => !q || [historyTitle(e), historyPlayer(e.white), historyPlayer(e.black), e.opening].some(s => s?.toLowerCase().includes(q)));
  const missing = S.history.list.filter(needsAnalysis).length;
  $('btnAnalyzeMissing').classList.toggle('hidden', !missing || !!S.batch);
  $('btnAnalyzeMissing').textContent = t('app.history.analyzeMissing', { count: missing });
  $('historySearch').classList.toggle('hidden', S.history.loaded && !S.history.list.length); // nothing to search
  const byGame = exercisesByGame();
  $('historyList').innerHTML = items.length ? items.map(e => {
    const title = esc(historyTitle(e));
    return `
    <div class="history-item ${e.id === S.game.id ? 'current' : ''}" data-id="${esc(e.id)}">
      <div class="h-title"><button class="h-open" title="${esc(t('app.history.open', { title: historyTitle(e) }))}">${title}</button></div>
      <div class="h-actions">
        <button class="tertiary" data-act="rename" data-icon="pencil" title="${esc(t('app.history.rename'))}" aria-label="${esc(t('app.history.renameLabel', { title: historyTitle(e) }))}"></button>
        <button class="tertiary" data-act="delete" data-icon="trash-2" title="${esc(t('app.history.delete'))}" aria-label="${esc(t('app.history.deleteLabel', { title: historyTitle(e) }))}"></button>
      </div>
      <div class="h-meta">
        <span>${has(`app.history.source.${e.source}`) ? esc(t(`app.history.source.${e.source}`)) : ''}</span>
        <span>${esc(t('app.history.moves', { count: e.moves ?? 0 }))}</span>
        ${historyResult(e)}
        ${e.accuracy ? `<span class="h-acc">${esc(t('app.history.accuracy', { w: formatNumber(e.accuracy.w), b: formatNumber(e.accuracy.b) }))}</span>` : needsAnalysis(e) ? `<span class="h-pending">${esc(t('app.history.notAnalyzed'))}</span>` : ''}
        <span>${esc(e.played ? t('app.history.playedOn', { date: dayText(e.played) }) : dateText(new Date(e.updatedAt), true))}</span>
      </div>
      ${byGame.get(e.id) ? `<button class="h-practice small" data-act="practice" data-icon="play" title="${esc(t('app.history.practiceTip'))}">${esc(t('app.history.exercises', { count: byGame.get(e.id).total, solved: byGame.get(e.id).solved }))}</button>` : ''}
    </div>`;
  }).join('')
    : !S.history.loaded || q ? `<div class="history-empty">${esc(t(!S.history.loaded ? 'app.history.loading' : 'app.history.noMatch'))}</div>`
      : emptyState('app.history.emptyTitle', 'app.history.empty', { act: 'import', label: t('app.history.emptyButton'), icon: 'download', primary: true });
}

/**
 * An empty state (GUIA.md › empty states and first run): a headline that says what the place is
 * for, one sentence, and the button for the next step. The button is handled by `data-empty-act`.
 */
function emptyState(titleKey, textKey, button) {
  return `<div class="empty-state"><h3>${esc(t(titleKey))}</h3><p>${esc(t(textKey))}</p>${button
    ? `<button type="button" class="${button.primary ? 'primary' : ''}" data-empty-act="${button.act}" data-icon="${button.icon}">${esc(button.label)}</button>` : ''}</div>`;
}

const EMPTY_ACTIONS = {
  history: () => toggleHistory(true),
  import: () => { toggleHistory(false); openImport(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-empty-act]');
  if (b) EMPTY_ACTIONS[b.dataset.emptyAct]?.();
});

/** Ctrl+F: opens the history (if needed) with the search box ready to type. */
function searchHistory() {
  if (!S.history.open) toggleHistory(true);
  $('historySearch').focus();
  $('historySearch').select();
}

function toggleHistory(open = !S.history.open) {
  const wasOpen = S.history.open;
  S.history.open = open;
  $('historyPanel').inert = !open;
  if (wasOpen && !open && $('historyPanel').contains(document.activeElement)) $('btnHistory').focus();
  $('historyPanel').classList.toggle('open', open);
  $('historyPanel').setAttribute('aria-hidden', String(!open));
  $('historyBackdrop').classList.toggle('hidden', !open);
  if (open) {
    renderHistory();
    refreshHistory();
    $('historySearch').focus();
    ensureExercises().then(renderHistory); // how many exercises each game has
  }
}

// ---------------------------------------------------------------- "Play" panel
function renderNewGame() {
  const custom = S.setup.customElo;
  const extra = ['custom', t('app.newGame.customOption', { elo: custom })];
  $('newSideW').innerHTML = sideOptions(S.setup.w, extra);
  $('newSideB').innerHTML = sideOptions(S.setup.b, extra);
  $('eloCustom').classList.toggle('hidden', S.setup.w !== 'custom' && S.setup.b !== 'custom');
  const describe = (value, color) => {
    const side = esc(t(color === 'w' ? 'common.white' : 'common.black'));
    if (value === 'human') return t('app.newGame.describeYou', { side });
    const bot = value === 'custom' ? customBot(custom) : BOTS[+value.split(':')[1]];
    return t('app.newGame.describeBot', { side, avatar: avatarIcon(bot), name: esc(bot.name), elo: esc(eloLabel(bot.elo)), level: esc(levelText(bot.elo)), desc: esc(botDesc(bot)) });
  };
  $('newBotInfo').innerHTML = `${describe(S.setup.w, 'w')}<br>${describe(S.setup.b, 'b')}`;
  renderEditor();
}

// ---------------------------------------------------------------- Setting up the board
// In the "Play" tab the board can be edited: place pieces with a click (brush), drag them from the
// palette, move them or remove them. The setup is remembered when switching tabs.
const ROLES = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
// "white queen" / "dama blanca"
const pieceName = (role, color) => t(`app.editor.pieces.${color}.${role}`);
const KINGS_ONLY = '4k3/8/8/8/8/8/8/4K3';

// Castling rights the user unticked among the ones the position allows
const offRights = parts => new Set([...possibleCastling(parts.board)].filter(r => !parts.castling.includes(r)));

function loadEditParts(parts) {
  Object.assign(S.edit, { board: parts.board, turn: parts.turn, off: offRights(parts) });
  refresh();
  renderEditor();
}

function enterEditMode() {
  if (S.edit) return;
  const saved = S.setup.position;
  const parts = parseFenParts(START_FEN);
  S.edit = saved ? { ...saved, off: new Set(saved.off), brush: null } : { board: parts.board, turn: parts.turn, off: new Set(), brush: null };
  S.bot.token++; // a bot of the open game does not move while you set up the board
  S.bot.thinking = false;
  stopEngine();
  for (const [id, color] of [['paletteW', 'white'], ['paletteB', 'black']]) {
    $(id).innerHTML = ROLES.map(role => `<button type="button" class="palette-btn" data-role="${role}" data-color="${color}" aria-pressed="false"><piece class="${role} ${color}"></piece></button>`).join('');
  }
}

function leaveEditMode() {
  if (!S.edit) return;
  S.setup.position = { board: S.edit.board, turn: S.edit.turn, off: [...S.edit.off] };
  S.edit = null;
  cg.set({ movable: { free: false }, draggable: { deleteOnDropOff: false } });
}

const editCastling = () => [...possibleCastling(S.edit.board)].filter(r => !S.edit.off.has(r)).join('');
const editFen = () => buildFen(S.edit.board, S.edit.turn, editCastling());

function applyEditBoard() {
  const painting = S.edit.brush != null;
  cg.set({
    fen: S.edit.board,
    orientation: S.orientation,
    lastMove: undefined,
    check: false,
    turnColor: S.edit.turn === 'w' ? 'white' : 'black',
    movable: { free: true, color: painting ? undefined : 'both', dests: new Map() },
    draggable: { deleteOnDropOff: true },
  });
  cg.setAutoShapes([]);
}

function onEditChange() {
  if (!S.edit) return;
  S.edit.board = cg.getFen();
  renderEditor();
}

// A click on a square with the brush or the eraser
function onSquareSelect(key) {
  const brush = S.edit?.brush;
  if (!brush) return;
  if (brush === 'eraser') cg.setPieces(new Map([[key, undefined]]));
  else {
    // Clicking again with the same piece removes it (to correct quickly)
    const there = cg.state.pieces.get(key);
    const same = there && there.role === brush.role && there.color === brush.color;
    cg.setPieces(new Map([[key, same ? undefined : { role: brush.role, color: brush.color }]]));
  }
  cg.selectSquare(null);
  onEditChange();
}

function setBrush(brush) {
  S.edit.brush = brush;
  applyEditBoard();
  renderEditor();
}

function renderEditor() {
  if (!S.edit) return;
  const { brush } = S.edit;
  document.querySelectorAll('.palette-btn').forEach(p => {
    const on = !!brush?.role && p.dataset.role === brush.role && p.dataset.color === brush.color;
    p.setAttribute('aria-pressed', String(on));
    p.title = t('app.editor.paletteTip', { piece: pieceName(p.dataset.role, p.dataset.color) });
    p.setAttribute('aria-label', t('app.editor.place', { piece: pieceName(p.dataset.role, p.dataset.color) }));
  });
  $('btnEraser').classList.toggle('active', brush === 'eraser');
  $('btnEraser').setAttribute('aria-pressed', String(brush === 'eraser'));
  $('btnHand').classList.toggle('active', brush == null);
  $('btnHand').setAttribute('aria-pressed', String(brush == null));
  $('brushHint').innerHTML = brush === 'eraser' ? esc(t('app.editor.brushEraser'))
    : brush ? t('app.editor.brushPiece', { piece: esc(pieceName(brush.role, brush.color)) })
      : esc(t('app.editor.brushMove'));

  const possible = possibleCastling(S.edit.board);
  $('editCastling').innerHTML = `<span>${esc(t('app.editor.castling'))}</span>` + [...'KQkq'].map(r => {
    const ok = possible.includes(r);
    return `<label title="${ok ? '' : esc(t('app.editor.castlingImpossible'))}"><input type="checkbox" data-right="${r}" ${ok ? '' : 'disabled'} ${ok && !S.edit.off.has(r) ? 'checked' : ''}> ${esc(t(`app.editor.castlingRight.${r === r.toUpperCase() ? 'w' : 'b'}${r.toUpperCase()}`))}</label>`;
  }).join('');
  $('editTurn').value = S.edit.turn;

  const budget = pieceBudget(S.edit.board);
  // Only worth showing once a side has pieces beyond a normal game's set
  $('pieceBudget').innerHTML = ['w', 'b'].map(c => {
    const { used, pawns } = budget[c];
    if (used - pawns <= 0) return '';
    const left = MAX_EXTRA - used;
    const side = t(c === 'w' ? 'common.white' : 'common.black');
    const tip = esc(t('app.editor.budgetTip'));
    return left >= 0
      ? `<span title="${tip}">${esc(t('app.editor.canAdd', { side, count: left }))}</span>`
      : `<span class="over" title="${tip}">${esc(t('app.editor.tooMany', { side, count: -left }))}</span>`;
  }).join('');

  const fen = editFen();
  if (document.activeElement !== $('editFen')) $('editFen').value = fen;
  const problems = positionProblems(fen);
  const short = problemSummary(budget, problems);
  $('editProblems').className = `problems notice ${problems.length ? 'error' : 'success ok'}`;
  $('editProblems').textContent = problems.length ? short : t('app.editor.playable');
  // The detail (Stockfish's piece limit, every problem) is behind "Why?"
  const detail = problems.filter(p => p !== short);
  $('editProblemsWhy').classList.toggle('hidden', !detail.length);
  $('editProblemsDetail').innerHTML = detail.map(p => `<p>${esc(p)}</p>`).join('');
  $('btnStart').disabled = problems.length > 0;
}

// The editor's problem in one sentence with its fix: "Remove 7 white pieces to be able to play"
// when a side has more pieces than Stockfish accepts, otherwise the first problem
function problemSummary(budget, problems) {
  if (!problems.length) return '';
  const over = ['w', 'b'].filter(c => budget[c].used > MAX_EXTRA && budget[c].pawns <= MAX_EXTRA);
  if (over.length && problems.length === over.length) {
    return over.map(c => t(`app.editor.removePieces.${c}`, { count: budget[c].used - MAX_EXTRA })).join(' ');
  }
  return problems[0];
}

// ---------------------------------------------------------------- General render
function refresh() {
  updateBoard();
  renderTags();
  renderPlayers();
  renderMoveList();
  renderVariation();
  renderComment();
  renderKeyReview();
  renderGraph();
  renderSummary();
  renderKeySummary();
  renderProgress();
  renderReviewButton();
  renderModeNotice();
  scheduleLive();
  renderLive();
  renderEvalBar();
  renderStatus();
  renderStartHere();
  renderWhatsNew();
  renderTip();
  renderBoardAccess();
}

// ---------------------------------------------------------------- Board accessibility (design.md §9)
// "Your move" field, "Describe" and "Threat" under the board, with one message line for the three.

/** Where a typed move would go: { fen, can } (can: it is your turn there), or null (editor). */
function typingTarget() {
  if (S.edit || S.view === 'new') return null;
  if (S.view === 'practice') {
    const cur = S.practice.cur;
    return cur ? { fen: cur.fen, can: !cur.done && !cur.busy && turnOf(cur.fen) === cur.ex.color } : null;
  }
  const kb = keyBoardState();
  if (kb) return { fen: kb.fen, can: kb.movable === turnOf(kb.fen) };
  const fen = current().fen;
  return { fen, can: canUserMove(fen) && !new Chess(fen).isGameOver() };
}

/** Shows a message under the board for the position `fen`; it goes when that position changes. */
function boardMessage(fen, render, cls = '') {
  S.boardMsg = { fen, render, cls };
  renderBoardMessage();
}

function renderBoardMessage() {
  const el = $('boardMessage');
  const target = typingTarget();
  const msg = S.boardMsg;
  if (msg && (!target || msg.fen !== target.fen)) S.boardMsg = null;
  const html = S.boardMsg ? S.boardMsg.render() : '';
  if (el.innerHTML !== html) el.innerHTML = html;
  el.className = `board-message ${S.boardMsg?.cls || ''}`;
}

/** The board's name for screen readers, the "Threat" button and the message line. */
function renderBoardAccess() {
  const target = typingTarget();
  if (target?.fen) $('board').setAttribute('aria-label', t('app.board.name', { turn: turnWords(target.fen) }));
  if (S.threat && (S.view !== 'game' || S.threat.fen !== current().fen)) S.threat = null;
  const on = !!S.threat;
  const btn = $('btnThreat');
  btn.setAttribute('aria-pressed', String(on));
  $('btnThreatLabel').textContent = t(on ? 'app.board.threatHide' : 'app.board.threat');
  btn.title = t(on ? 'app.board.threatHideTip' : 'app.board.threatTip');
  btn.disabled = S.view !== 'game' || keyHides();
  $('typeMove').disabled = !target;
  renderBoardMessage();
}

// ---- "Your move"
function typedResult() {
  const target = typingTarget();
  const text = $('typeMove').value;
  if (!target?.fen || !text.trim()) return { target, res: null };
  return { target, res: parseTypedMove(text, target.fen) };
}

function typedMessage(text, res) {
  if (res.ok) return { render: () => esc(t('app.access.preview', { move: moveWords(res.move) })), cls: '' };
  const values = { text: text.trim() };
  if (res.error === 'ambiguous') {
    values.moves = res.matches.map(m => displaySan(m)).join(', ');
    values.example = displaySan(res.matches[0]);
  }
  return { render: () => esc(t(`app.access.${res.error}`, values)), cls: 'error' };
}

function onTypeInput() {
  const { target, res } = typedResult();
  if (!res || res.error === 'empty') { S.boardMsg = null; return renderBoardMessage(); }
  const text = $('typeMove').value;
  const m = typedMessage(text, res);
  boardMessage(target.fen, m.render, m.cls);
}

function onTypeEnter() {
  const { target, res } = typedResult();
  if (!res) return;
  if (!res.ok) return onTypeInput();
  if (!target.can) {
    const playing = S.view === 'practice' || keyBoardState() || hasBot();
    return boardMessage(target.fen, () => esc(t(playing ? 'app.access.notYourTurn' : 'app.access.notHere')), 'error');
  }
  const rec = applyMove(target.fen, { from: res.move.from, to: res.move.to, promotion: res.move.promotion });
  if (!rec) return;
  $('typeMove').value = '';
  S.boardMsg = null;
  playMove(rec);
}

// ---- "Describe"
function describeBoard() {
  const target = typingTarget();
  if (!target?.fen) return;
  const fen = target.fen;
  boardMessage(fen, () => {
    const d = describePosition(fen);
    return esc(`${d.white} ${d.black} ${d.turn}`);
  });
}

// ---- "Threat" (X): what the opponent would play if it were their turn, as the red arrow
function nullMoveFen(fen) {
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  return parts.join(' ');
}

async function toggleThreat() {
  if (S.view !== 'game' || S.edit || keyHides()) return;
  const fen = current().fen;
  if (S.threat?.fen === fen) {
    S.threat = null;
    S.boardMsg = null;
    return refresh();
  }
  const c = new Chess(fen);
  if (c.isGameOver()) return boardMessage(fen, () => esc(t('app.threat.over')));
  if (c.inCheck()) return boardMessage(fen, () => esc(t('app.threat.inCheck')));
  if (!engineFree() || S.bot.thinking) return boardMessage(fen, () => esc(t('app.threat.busy')), 'error');
  const threat = { fen, loading: true };
  S.threat = threat;
  boardMessage(fen, () => esc(t('app.threat.thinking')));
  clearTimeout(liveTimer);
  S.live = {};
  stopEngine();
  refresh();
  const other = nullMoveFen(fen);
  const res = await evalFen(other, 14);
  if (S.threat !== threat) return;
  threat.loading = false;
  const uci = res?.pv?.[0];
  let move = null;
  try { move = uci ? new Chess(other).move(uciToObj(uci)) : null; } catch { /* not legal */ }
  if (!move) {
    S.threat = null;
    boardMessage(fen, () => esc(t('app.threat.none')), 'error');
    return refresh();
  }
  threat.uci = uci;
  threat.move = move;
  boardMessage(fen, () => t('app.threat.text', {
    side: esc(t(`app.threat.side.${move.color === 'w' ? 'white' : 'black'}`)), move: sanHtml(move.san), words: esc(moveWords(move)),
  }), 'threat');
  announce(t('app.threat.text', { side: t(`app.threat.side.${move.color === 'w' ? 'white' : 'black'}`), move: displaySan(move.san), words: moveWords(move) }));
  refresh();
}

$('btnThreat').onclick = () => toggleThreat();
$('btnDescribe').onclick = () => describeBoard();
$('typeMove').addEventListener('input', onTypeInput);
$('typeMove').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); onTypeEnter(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); $('typeMove').value = ''; S.boardMsg = null; renderBoardMessage(); $('typeMove').blur(); }
});

function switchView(view) {
  const wasEditing = !!S.edit, wasPracticing = S.view === 'practice';
  if (settings.lastView !== view) setSetting('lastView', view);
  if (view !== 'new') leaveEditMode();
  else enterEditMode();
  S.view = view;
  document.querySelectorAll('.topbar .tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $('panelGame').classList.toggle('hidden', view !== 'game');
  $('panelNew').classList.toggle('hidden', view !== 'new');
  $('panelPractice').classList.toggle('hidden', view !== 'practice');
  document.body.classList.toggle('editing', view === 'new');
  document.body.classList.toggle('practicing', view === 'practice');
  if (view === 'new') renderNewGame();
  if (view === 'practice') enterPractice();
  if (wasEditing !== !!S.edit || wasPracticing !== (view === 'practice')) refresh();
  if (view === 'game') maybeBotMove(); // the bot resumes if it was waiting while you set up the board
  scheduleLive();
}

// ---------------------------------------------------------------- Import dialog
const importState = { src: 'chesscom' };

// ---------------------------------------------------------------- Practice: exercises from your mistakes
// They come from the analyzed games in the history (see practice.js). They are solved by moving on
// the board: Stockfish's move always counts; another move is checked by the engine, and if it is
// just as good it counts too. In mates the opponent replies and you have to reach the mate.
const exerciseCache = new Map(); // "id@updatedAt" → that game's exercises
let practiceSaveTimer = null;

// Sides you played in a saved game
function myColors(game) {
  if (game.mine) return [game.mine];
  for (const name of [storageGet('user-chesscom'), storageGet('user-lichess')]) {
    const c = colorOf(game, name);
    if (c) return [c];
  }
  const humans = ['w', 'b'].filter(c => game.sides[c].type === 'human');
  return game.source !== 'import' && humans.length === 1 ? humans : [];
}

async function loadExercises() {
  const P = S.practice;
  P.loading = true;
  renderPractice();
  if (!P.progress) {
    try { P.progress = migrateProgress((await (await fetch('/api/practice')).json()).exercises); } catch { P.progress = {}; }
  }
  const all = [];
  for (const e of (await fetchHistory()).filter(x => x.accuracy)) {
    const key = `${e.id}@${e.updatedAt}`;
    let list = exerciseCache.get(key);
    if (!list) {
      list = [];
      try {
        const game = parseGame(await (await fetch(`/api/games/${e.id}`)).json());
        const colors = myColors(game);
        const results = analysisResults(game);
        if (colors.length && results.every(Boolean)) {
          const moves = replay(game);
          const info = analyzeGame({ startFen: game.startFen, moves, ratings: ratings(game) }, results, openingBook).info;
          const when = playedDate(game) || new Date(game.createdAt).toISOString().slice(0, 10);
          const result = game.result?.result || game.headers?.Result;
          list = [
            ...exercisesFrom({ gameId: game.id, startFen: game.startFen, moves, results, info, colors }),
            ...convertFrom({ gameId: game.id, startFen: game.startFen, moves, results, colors, result, ratings: ratings(game) }),
          ].map(x => ({ ...x, opponent: sideName(game, other(x.color)), when }));
        }
      } catch (err) {
        console.error(`[practice] ${e.id}: ${err.message}`);
      }
      exerciseCache.set(key, list);
      await new Promise(r => setTimeout(r)); // let the interface breathe between games
    }
    all.push(...list);
  }
  P.list = dedupe(all);
  P.loading = false;
}

async function enterPractice() {
  S.bot.token++; // a bot of the open game does not move while you practice
  S.bot.thinking = false;
  await loadExercises();
  if (S.view !== 'practice') return;
  const P = S.practice;
  if (P.gameId && !P.list.some(ex => ex.gameId === P.gameId)) P.gameId = null; // that game has no exercises now
  if (!P.cur || !scopedList().some(ex => ex.id === P.cur.ex.id)) startExercise(pickNext(scopedList(), P.progress, { group: P.group }));
  else renderPractice();
}

// The exercises keep explanation sentences and names in the language they were built in: after a
// language change they are built again and the current one is swapped for its new copy.
async function relocalizePractice() {
  exerciseCache.clear();
  if (S.view !== 'practice' || !S.practice.list) return;
  await loadExercises();
  const cur = S.practice.cur;
  const fresh = cur && S.practice.list.find(x => x.id === cur.ex.id);
  if (fresh) cur.ex = fresh;
  renderPractice();
}

function startExercise(ex) {
  S.practice.flipped = false;
  S.practice.cur = ex && {
    ex, fen: ex.fen, last: undefined, stepFen: ex.fen, stepLast: undefined,
    n: ex.mateIn, pv: ex.pv, pvIdx: 0, target: ex.score, moves: [],
    wrong: 0, hint: 0, done: false, busy: false, shapes: [], feedback: null,
    // Convert advantages: the game from the exercise on, your moves so far, the last evaluation,
    // Stockfish's move for the position on the board (when known) and whether a move was shown
    ...(ex.kind === 'convert' ? { chess: new Chess(ex.fen), turns: 0, score: ex.score, bestHere: ex.best, bestFen: ex.fen, helped: false } : {}),
  };
  updateBoard();
  renderPractice();
}

// The exercises being practiced: all of them, or only those of one game (S.practice.gameId)
const inScope = ex => !S.practice.gameId || ex.gameId === S.practice.gameId;
const scopedList = () => (S.practice.list || []).filter(inScope);
// ahead: "Keep practicing" was chosen, so exercises whose day has not come keep coming
const nextExercise = () => startExercise(pickNext(scopedList(), S.practice.progress || {}, { group: S.practice.group, exclude: S.practice.cur?.ex.id, ahead: S.practice.ahead }));

// Exercises per game, for the history: Map gameId → { total, solved }
function exercisesByGame() {
  const map = new Map();
  const progress = S.practice.progress || {};
  for (const ex of S.practice.list || []) {
    const m = map.get(ex.gameId) || { total: 0, solved: 0 };
    m.total++;
    if (['solved', 'mastered'].includes(statusOf(progress[ex.id]))) m.solved++;
    map.set(ex.gameId, m);
  }
  return map;
}

// Loads the exercises once (the history shows how many each game has) without opening Practice
let exercisesLoading = null;
function ensureExercises() {
  if (S.practice.list) return Promise.resolve();
  exercisesLoading ||= loadExercises().finally(() => { exercisesLoading = null; });
  return exercisesLoading;
}

// Practice only the exercises of one game (from its button in the history), or all again (null)
function practiceGame(gameId) {
  S.practice.gameId = gameId;
  S.practice.group = 'all';
  S.practice.ahead = false;
  S.practice.undoProgress = null;
  if (gameId) toggleHistory(false);
  if (S.view !== 'practice') {
    S.practice.cur = null; // enterPractice picks the first exercise of the new scope
    switchView('practice');
  } else nextExercise();
}

function applyPracticeBoard() {
  const cur = S.practice.cur;
  if (!cur) {
    cg.set({ fen: START_FEN, orientation: 'white', lastMove: undefined, check: false, movable: { color: undefined, dests: new Map() } });
    cg.setAutoShapes([]);
    return;
  }
  const c = new Chess(cur.fen);
  const turn = colorName(c.turn());
  const canMove = !cur.done && !cur.busy && c.turn() === cur.ex.color;
  cg.set({
    fen: cur.fen, orientation: colorName(S.practice.flipped ? other(cur.ex.color) : cur.ex.color), turnColor: turn, lastMove: cur.last,
    check: c.inCheck() ? turn : false,
    movable: { free: false, color: canMove ? turn : undefined, dests: canMove ? legalDests(c) : new Map() },
  });
  cg.setAutoShapes(cur.shapes);
}

// Can the engine check moves now? (not while it analyzes games or the open game)
const engineFree = () => engine.ws.readyState === WebSocket.OPEN && !S.batch && !S.review?.running;

function evalFen(fen, depth = 16) {
  return new Promise(resolve => {
    let last = null;
    const timer = setTimeout(() => resolve(null), 20000);
    engine.analyze(fen, { multipv: 1, depth }, info => { if (!info.multipv || info.multipv === 1) last = info; }, () => { clearTimeout(timer); resolve(last); });
  });
}

// Practice feedback is kept as a render function, so a language change redraws it
const feedback = (type, render) => ({ type, render });

async function practiceMove(rec) {
  const cur = S.practice.cur;
  if (!cur || cur.done || cur.busy) return updateBoard();
  if (cur.ex.kind === 'convert') return convertMove(rec);
  moveMade(rec);
  cur.fen = rec.fen;
  cur.last = [rec.from, rec.to];
  cur.shapes = [];
  cur.moves.push(rec.san);
  if (new Chess(rec.fen).isCheckmate()) return solvePractice();
  const expected = cur.pv?.[cur.pvIdx];
  if (expected === rec.uci) {
    if (cur.ex.kind !== 'mate') return solvePractice();
    const reply = cur.pv[cur.pvIdx + 1];
    if (reply) {
      cur.pvIdx += 2;
      cur.n -= 1;
      return opponentReply(reply);
    }
  }
  // Another move: Stockfish checks it
  if (!engineFree()) {
    const busy = !!S.batch;
    return practiceWrong(() => t(busy ? 'app.practice.notEngineMoveBusy' : 'app.practice.notEngineMove'));
  }
  cur.busy = true;
  cur.feedback = feedback('info', () => esc(t('app.practice.checking')));
  updateBoard();
  renderPractice();
  const res = await evalFen(rec.fen);
  if (S.practice.cur !== cur) return;
  cur.busy = false;
  const verdict = () => judge({ kind: cur.ex.kind, color: cur.ex.color, n: cur.n, target: cur.target, after: res?.score });
  const v = verdict();
  if (!v.ok) return practiceWrong(() => verdict().text);
  if (cur.ex.kind !== 'mate' || !res.pv?.[0]) return solvePractice();
  // The mate goes on another way: from here the engine's line leads
  cur.pv = res.pv;
  cur.pvIdx = 1;
  cur.n = v.remaining;
  opponentReply(res.pv[0]);
}

async function opponentReply(uci) {
  const cur = S.practice.cur;
  cur.busy = true;
  const n = cur.n;
  cur.feedback = feedback('ok', () => esc(t('app.practice.goodReply', { n })));
  updateBoard();
  renderPractice();
  await sleep(700);
  if (S.practice.cur !== cur) return;
  const rec = applyMove(cur.fen, uci);
  cur.busy = false;
  if (!rec) return solvePractice();
  moveMade(rec);
  cur.fen = cur.stepFen = rec.fen;
  cur.last = cur.stepLast = [rec.from, rec.to];
  cur.moves.push(rec.san);
  cur.feedback = feedback('ok', () => t('app.practice.opponentPlayed', { move: sanHtml(rec.san), n }));
  updateBoard();
  renderPractice();
}

// text: function returning the reason, so it follows the language
function practiceWrong(text) {
  const cur = S.practice.cur;
  cur.wrong++;
  cur.busy = true;
  cur.feedback = feedback('bad', () => esc(t('app.practice.wrong', { text: text() })));
  announce(`${t('app.access.wrong')} ${text()}`);
  updateBoard();
  renderPractice();
  setTimeout(() => {
    if (S.practice.cur !== cur) return;
    cur.fen = cur.stepFen;
    cur.last = cur.stepLast;
    cur.moves.pop();
    cur.busy = false;
    updateBoard();
    renderPractice();
  }, 1300);
}

const playedNote = ex => `<p class="played-note">${ex.bad
  ? t('app.practice.playedWhy', { move: moveLabel(ex.fen, ex.playedSan), why: sanTextHtml(ex.bad) })
  : t('app.practice.played', { move: moveLabel(ex.fen, ex.playedSan) })}</p>`;

function solvePractice() {
  const cur = S.practice.cur;
  cur.done = true;
  cur.busy = false;
  const firstTry = cur.wrong === 0 && cur.hint < 2;
  saveAttempt(cur.ex.id, firstTry);
  const sameAsBest = cur.moves[0] === cur.ex.bestSan;
  announce(t('app.access.correct'));
  cur.feedback = feedback('ok', () => {
    const ex = cur.ex;
    const why = ex.better ? t('app.practice.why', { move: sanHtml(ex.bestSan), text: sanTextHtml(ex.better) }) : '';
    return `<strong>${esc(t('app.practice.correct'))}</strong> ${esc(comeBackText(ex.id))}`
      + (why ? `<p>${sameAsBest ? why : t('app.practice.otherMove', { why })}</p>` : '')
      + playedNote(ex);
  });
  updateBoard();
  renderPractice();
}

// Shows the whole solution on the board, move by move: up to the mate in mate exercises, and the
// line that shows what is won (up to 6 moves) in the others.
async function showPracticeSolution() {
  const cur = S.practice.cur;
  if (!cur || cur.done || cur.busy) return;
  if (cur.ex.kind === 'convert') return convertShowMove();
  cur.done = true;
  cur.busy = true;
  saveAttempt(cur.ex.id, false);
  cur.fen = cur.stepFen;
  cur.last = cur.stepLast;
  const start = cur.fen;
  const first = start === cur.ex.fen;
  let line = (cur.pv || []).slice(cur.pvIdx || 0);
  if (!line.length) line = [cur.ex.best];
  if (cur.ex.kind !== 'mate') line = line.slice(0, 6);
  const recs = [];
  let fen = start;
  for (const uci of line) {
    const rec = applyMove(fen, uci);
    if (!rec) break;
    recs.push({ ...rec, before: fen });
    fen = rec.fen;
    if (new Chess(fen).isGameOver()) break;
  }
  if (!recs.length) { cur.busy = false; return renderPractice(); }
  const lineText = () => recs.map((r, i) => (i === 0 || r.before.split(' ')[1] === 'w' ? moveLabel(r.before, r.san) : sanHtml(r.san))).join(' ');
  cur.shapes = [{ orig: recs[0].from, dest: recs[0].to, brush: 'best' }];
  cur.feedback = feedback('info', () => {
    const ex = cur.ex;
    const shown = sanHtml(recs[0].san);
    return (first && ex.better
      ? t('app.practice.solutionWhy', { move: shown, why: sanTextHtml(ex.better) })
      : t('app.practice.solution', { move: shown }))
      + (recs.length > 1 ? `<p class="solution-line">${t('app.practice.solutionLine', { line: lineText() })}</p>` : '')
      + playedNote(ex);
  });
  updateBoard();
  renderPractice();
  // Play it on the board
  await sleep(900);
  for (const r of recs) {
    if (S.practice.cur !== cur) return;
    cur.fen = r.fen;
    cur.last = [r.from, r.to];
    cur.shapes = [];
    updateBoard();
    await sleep(850);
  }
  if (S.practice.cur !== cur) return;
  cur.busy = false;
  renderPractice();
}

// Start over: the exercises being practiced (all, or those of the chosen game) become "not tried"
// again, so they come back with the others. It can be undone right after.
const scopedProgressIds = () => scopedList().map(ex => ex.id).filter(id => S.practice.progress?.[id]);
function resetPracticeProgress() {
  const P = S.practice;
  const ids = P.gameId ? scopedProgressIds() : Object.keys(P.progress || {});
  if (!ids.length) return;
  P.undoProgress = P.progress;
  P.progress = Object.fromEntries(Object.entries(P.progress).filter(([id]) => !ids.includes(id)));
  putPracticeProgress();
  renderPractice();
}
function undoPracticeReset() {
  const P = S.practice;
  if (!P.undoProgress) return;
  P.progress = P.undoProgress;
  P.undoProgress = null;
  putPracticeProgress();
  renderPractice();
}

function practiceHint() {
  const cur = S.practice.cur;
  if (!cur || cur.done || cur.busy) return;
  if (cur.ex.kind === 'convert') return convertHint();
  cur.hint++;
  const move = cur.pv?.[cur.pvIdx];
  if (cur.hint >= 2 && move) {
    cur.shapes = [{ orig: move.slice(0, 2), brush: 'yellow' }];
    cur.feedback = feedback('info', () => t('app.practice.pieceHint', { square: move.slice(0, 2) }));
  } else {
    const n = cur.n;
    cur.feedback = feedback('info', () => esc(KINDS[cur.ex.kind].hint(n)));
  }
  updateBoard();
  renderPractice();
}

// When a just-practiced exercise comes back, in words (from its saved progress)
function comeBackText(id) {
  const e = entryOf(S.practice.progress?.[id]);
  if (!e || !e.level) return t('app.practice.comeBack');
  if (e.level >= MASTERED) return t('app.practice.mastered');
  return t('app.practice.comesBack', { when: t('app.practice.inDays', { count: daysBetween(dayKey(), e.due) }) });
}

// ---------------------------------------------------------------- Practice: convert advantages
// You play on from a position of your game where you were winning, against a bot at your opponent's
// level (practice.js convertBotElo). After each of your moves Stockfish checks that the advantage
// is still there (judgeConvert); it is passed by winning or keeping it for CONVERT_MOVES moves.
const convertProgress = (cur, turns, score) => t('app.practice.convert.progress', {
  n: turns, total: CONVERT_MOVES, advantage: advantageWords(score, cur.ex.color), score: scoreText(score, cur.ex.color),
});

function drawText(chess) {
  const reason = chess.isStalemate() ? 'stalemate' : chess.isInsufficientMaterial() ? 'insufficient-material'
    : chess.isThreefoldRepetition() ? 'repetition' : 'fifty-moves';
  return t('app.practice.convert.draw', { reason: t(`app.reasonShort.${reason}`) });
}

async function convertMove(rec) {
  const cur = S.practice.cur;
  // Without Stockfish the move cannot be checked: the board goes back and it says why
  if (!engineFree()) {
    cur.feedback = feedback('info', () => esc(t('app.practice.convert.busy')));
    updateBoard();
    return renderPractice();
  }
  const color = cur.ex.color;
  moveMade(rec);
  cur.chess.move(uciToObj(rec.uci));
  cur.fen = cur.stepFen = rec.fen;
  cur.last = cur.stepLast = [rec.from, rec.to];
  cur.shapes = [];
  cur.moves.push(rec.san);
  const turns = ++cur.turns;
  if (cur.chess.isCheckmate()) return endConvert(true, () => t('app.practice.convert.mate'));
  if (cur.chess.isDraw()) return endConvert(false, () => drawText(cur.chess));
  cur.busy = true;
  cur.feedback = feedback('info', () => esc(t('app.practice.checking')));
  updateBoard();
  renderPractice();
  const res = await evalFen(rec.fen, 14);
  if (S.practice.cur !== cur) return;
  const score = res?.score || cur.score;
  const verdict = () => judgeConvert({ color, start: cur.ex.score, after: res?.score, done: turns });
  const v = verdict();
  cur.score = score;
  if (v.state === 'failed') return endConvert(false, () => t('app.practice.convert.failed', { text: verdict().text }));
  if (v.state === 'passed') {
    return endConvert(true, () => t('app.practice.convert.passed', {
      moves: CONVERT_MOVES, advantage: advantageWords(score, color), score: scoreText(score, color),
    }));
  }
  // The bot replies
  cur.feedback = feedback('ok', () => esc(`${convertProgress(cur, turns, score)} ${t('app.practice.convert.thinking')}`));
  renderPractice();
  const t0 = performance.now();
  let uci = null, error = null;
  for (let attempt = 0; attempt < 2 && !uci && !error; attempt++) {
    try { uci = await engine.botMove(rec.fen, cur.ex.botElo); } catch (err) { error = err; }
  }
  const wait = 500 - (performance.now() - t0);
  if (wait > 0) await sleep(wait);
  if (S.practice.cur !== cur) return;
  const reply = uci && applyMove(rec.fen, uci);
  cur.busy = false;
  if (!reply) {
    // The exercise cannot go on: it is not counted, and it can be tried again
    cur.done = true;
    cur.feedback = feedback('bad', () => esc(t('app.practice.convert.botError', { error: error ? engineErrorText(error) : '?' })));
    updateBoard();
    return renderPractice();
  }
  moveMade(reply);
  cur.chess.move(uciToObj(uci));
  cur.fen = cur.stepFen = reply.fen;
  cur.last = cur.stepLast = [reply.from, reply.to];
  cur.moves.push(reply.san);
  // Stockfish's line already says what to play next when the bot chose its move
  cur.bestHere = res?.pv?.[0] === uci ? res.pv[1] || null : null;
  cur.bestFen = reply.fen;
  if (cur.chess.isCheckmate()) return endConvert(false, () => t('app.practice.convert.mated'));
  if (cur.chess.isDraw()) return endConvert(false, () => drawText(cur.chess));
  cur.feedback = feedback('ok', () => `${esc(convertProgress(cur, turns, score))} ${t('app.practice.convert.opponentPlayed', { move: sanHtml(reply.san) })}`);
  updateBoard();
  renderPractice();
}

const convertPlayedNote = ex => `<p class="played-note">${t(ex.result === '1/2-1/2' ? 'app.practice.convert.playedDraw' : 'app.practice.convert.playedLoss', { move: moveLabel(ex.fen, ex.playedSan) })}</p>`;

function endConvert(passed, text) {
  const cur = S.practice.cur;
  cur.done = true;
  cur.busy = false;
  cur.passed = passed;
  announce(text());
  saveAttempt(cur.ex.id, passed && cur.hint < 2 && !cur.helped);
  cur.feedback = feedback(passed ? 'ok' : 'bad', () => `<strong>${esc(text())}</strong> ${esc(comeBackText(cur.ex.id))}${convertPlayedNote(cur.ex)}`);
  updateBoard();
  renderPractice();
}

// Stockfish's move for the position on the board (asked only when not known yet)
async function convertBestHere(cur) {
  if (cur.bestHere && cur.bestFen === cur.fen) return cur.bestHere;
  if (!engineFree()) {
    cur.feedback = feedback('info', () => esc(t('app.practice.convert.busy')));
    renderPractice();
    return null;
  }
  cur.busy = true;
  cur.feedback = feedback('info', () => esc(t('app.practice.checking')));
  updateBoard();
  renderPractice();
  const res = await evalFen(cur.fen, 14);
  if (S.practice.cur !== cur) return null;
  cur.busy = false;
  cur.bestHere = res?.pv?.[0] || null;
  cur.bestFen = cur.fen;
  return cur.bestHere;
}

// First what to look for (the same for every move), then which piece to move in this position
async function convertHint() {
  const cur = S.practice.cur;
  if (!cur.hint) {
    cur.hint = 1;
    cur.feedback = feedback('info', () => esc(KINDS.convert.hint()));
    return renderPractice();
  }
  const move = await convertBestHere(cur);
  if (!move || S.practice.cur !== cur) return renderPractice();
  cur.hint = 2;
  cur.hintFen = cur.fen;
  cur.shapes = [{ orig: move.slice(0, 2), brush: 'yellow' }];
  cur.feedback = feedback('info', () => t('app.practice.pieceHint', { square: move.slice(0, 2) }));
  updateBoard();
  renderPractice();
}

// A good move for this position, as a green arrow (the exercise then comes back today)
async function convertShowMove() {
  const cur = S.practice.cur;
  const move = await convertBestHere(cur);
  if (!move || S.practice.cur !== cur) return renderPractice();
  const rec = applyMove(cur.fen, move);
  if (!rec) return renderPractice();
  cur.helped = true;
  cur.shapes = [{ orig: rec.from, dest: rec.to, brush: 'best' }];
  cur.feedback = feedback('info', () => t('app.practice.convert.goodMove', { move: sanHtml(rec.san) }));
  updateBoard();
  renderPractice();
}

function saveAttempt(id, firstTry) {
  const P = S.practice;
  P.progress = recordAttempt(P.progress || {}, id, firstTry);
  clearTimeout(practiceSaveTimer);
  P.undoProgress = null; // a new attempt ends the chance to undo a reset
  practiceSaveTimer = setTimeout(putPracticeProgress, 300);
}

function putPracticeProgress() {
  clearTimeout(practiceSaveTimer);
  fetch('/api/practice', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ exercises: S.practice.progress }) })
    .then(async r => { if (!r.ok) throw await responseError(r); })
    .catch(err => showError(t('app.practice.saveError', { error: err.message })));
}

async function openExerciseGame() {
  const ex = S.practice.cur?.ex;
  if (!ex) return;
  await openSaved(ex.gameId);
  if (S.game.id !== ex.gameId) return;
  S.ply = ex.ply + 1; // the move that was made, with its comment and the arrow of the best one
  S.variation = null;
  refresh();
}

function renderPractice() {
  if (S.view !== 'practice') return;
  renderBoardAccess();
  const P = S.practice, cur = P.cur;
  document.querySelectorAll('#practiceFilter button').forEach(b => b.classList.toggle('active', b.dataset.group === P.group));
  const show = (id, on) => $(id).classList.toggle('hidden', !on);
  show('practiceResetDone', !!P.undoProgress);
  show('btnPracticeReset', !P.undoProgress);
  $('btnPracticeReset').disabled = P.gameId ? !scopedProgressIds().length : !P.progress || !Object.keys(P.progress).length;
  $('btnPracticeReset').textContent = t(P.gameId ? 'app.practice.resetGame' : 'app.practice.reset');
  $('btnPracticeReset').title = t(P.gameId ? 'app.practice.resetGameTip' : 'app.practice.resetTip');
  $('practiceResetText').textContent = t(P.gameId ? 'app.practice.resetGameDone' : 'app.practice.resetDone');
  // Which game is being practiced, with the way back to all of them
  const entry = P.gameId && S.history.list.find(e => e.id === P.gameId);
  show('practiceGame', !!P.gameId);
  $('practiceGameText').textContent = P.gameId ? t('app.practice.onlyGame', { title: entry ? historyTitle(entry) : '…' }) : '';
  if (!P.list) {
    $('practiceStats').textContent = t('app.practice.searching');
    delete $('practiceStats').dataset.total;
    show('practiceBox', false);
    return;
  }
  const pool = scopedList().filter(ex => inGroup(ex, P.group));
  const c = countStatus(pool, P.progress);
  $('practiceStats').dataset.total = c.total;
  $('practiceStats').innerHTML = c.total ? t('app.practice.stats', { due: c.due, mastered: c.mastered }) : '';
  $('practiceTotal').textContent = c.total ? t('app.practice.total', { count: c.total, new: c.new }) : '';
  show('practiceBox', true);
  show('practiceButtons', !!cur);
  show('btnPracticeOpen', !!cur);
  show('practiceEmpty', !cur);
  if (!cur) {
    // No exercises at all: where they come from, with the way to get them. None left today: when
    // the next ones come, and the way to keep practicing anyway.
    const missing = S.history.list.filter(needsAnalysis).length;
    const doneToday = P.list.length > 0 && c.total > 0;
    const next = doneToday && nextReview(scopedList(), P.progress, { group: P.group });
    $('practiceSource').textContent = '';
    delete $('practiceSource').dataset.exercise; // no exercise on screen
    const [title, text] = !P.list.length ? [t('app.practice.noneYetTitle'), t('app.practice.noneYet')]
      : !c.total ? [t('app.practice.noneOfTypeTitle'), t('app.practice.noneOfType')]
      : [t('app.practice.doneToday'), next ? t('app.practice.nextReview', { count: next.count, when: t('app.practice.inDays', { count: daysBetween(dayKey(), next.due) }) }) : ''];
    $('practiceEmptyTitle').textContent = title;
    show('practiceEmptyTitle', true);
    $('practiceTask').textContent = text;
    $('practiceTask').classList.add('is-empty'); // the sentence of an empty state, not a task
    $('practiceFeedback').className = 'practice-feedback';
    $('practiceFeedback').innerHTML = '';
    show('btnPracticeImport', !P.list.length);
    show('btnPracticeAnalyze', !P.list.length && missing > 0);
    $('btnPracticeAnalyze').textContent = t('app.practice.analyzeMissing', { count: missing });
    $('btnPracticeAnalyze').disabled = !!S.batch;
    show('btnPracticeAhead', doneToday);
    return;
  }
  show('practiceEmptyTitle', false);
  $('practiceTask').classList.remove('is-empty');
  const ex = cur.ex;
  const src = $('practiceSource');
  src.textContent = t('app.practice.source', { opponent: ex.opponent, date: dayText(ex.when), n: ex.moveNumber });
  Object.assign(src.dataset, { exercise: ex.id, kind: ex.kind });
  $('practiceBox').dataset.fen = cur.fen; // the position on the board, for the end-to-end tests
  $('practiceTask').dataset.step = cur.done ? 'done' : cur.stepFen === ex.fen ? 'first' : 'continue';
  const convert = ex.kind === 'convert';
  $('practiceTask').innerHTML = cur.done ? ''
    : convert ? `${t(`app.practice.youPlay.${ex.color}`)} ${esc(t('app.practice.convert.task', {
      advantage: advantageWords(cur.score, ex.color), score: scoreText(cur.score, ex.color), moves: CONVERT_MOVES,
    }))} <span class="practice-bot">${esc(t('app.practice.convert.bot', { elo: eloLabel(ex.botElo), level: levelText(ex.botElo) }))}</span>`
      : `${t(`app.practice.youPlay.${ex.color}`)} ${esc(cur.stepFen === ex.fen ? t('app.practice.findBest') : t('app.practice.continueMate', { n: cur.n }))}`;
  const fb = cur.feedback;
  // Inline notice: ok → success, bad → error, info (hints, checking) → info
  const NOTICE = { ok: 'success', bad: 'error', info: 'info' };
  $('practiceFeedback').className = `practice-feedback notice ${NOTICE[fb?.type] || ''} ${fb?.type || ''}`;
  $('practiceFeedback').dataset.state = cur.done ? 'done' : fb?.type || '';
  $('practiceFeedback').innerHTML = fb ? fb.render() : '';
  $('btnPracticeHint').disabled = cur.done || cur.busy || (cur.hint >= 2 && (!convert || cur.hintFen === cur.fen));
  $('btnPracticeSolution').disabled = cur.done || cur.busy;
  $('btnPracticeSolution').textContent = t(convert ? 'app.practice.convert.showMove' : 'app.practice.solutionButton');
  $('btnPracticeSolution').title = t(convert ? 'app.practice.convert.showMoveTip' : 'app.practice.solutionTip');
  // Next is the main action only once it is over; until then, Skip (tertiary) leaves it for later
  show('btnPracticeNext', cur.done);
  show('btnPracticeSkip', !cur.done);
  show('btnPracticeRetry', convert && cur.done);
}

// ---------------------------------------------------------------- Importing and analyzing many games
const putGame = record => fetch(`/api/games/${record.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record) })
  .then(async r => { if (!r.ok) throw await responseError(r); });

// History games worth analyzing: imported or finished, without a complete analysis
const needsAnalysis = e => !e.accuracy && e.moves > 0 && (e.source === 'import' || !!e.result);

// Saves into the history every game of a PGN text (without repeating the ones already there)
async function importMany(text, { analyze }) {
  const pgns = splitPgn(text);
  const games = [];
  let bad = 0;
  for (const pgn of pgns) {
    try { games.push(gameFromPgn(pgn)); } catch { bad++; }
  }
  // For the file's owner (who plays in all of them) their color is saved, to see them from their side
  const owner = ownerOf(games);
  // In the history they are sorted by the date they were played (the most recent on top)
  const when = g => `${playedDate(g) || ''} ${g.headers.EndTime || g.headers.UTCTime || ''}`;
  const ordered = games.map((g, i) => ({ g, i })).sort((a, b) => when(a.g).localeCompare(when(b.g)) || a.i - b.i);
  const known = new Set((await fetchHistory()).flatMap(e => [e.key, e.link]).filter(Boolean));
  const base = Date.now() - ordered.length;
  const added = [];
  let repeated = 0;
  toast(t('app.import.importing', { count: games.length }), 60000);
  try {
    for (const [rank, { g }] of ordered.entries()) {
      const key = importKey(g);
      if (known.has(key)) { repeated++; continue; }
      known.add(key);
      const mine = colorOf(g, owner);
      const game = { ...g, createdAt: base + rank, updatedAt: base + rank, ...(mine ? { mine } : {}) };
      await putGame(withSummary(game));
      added.push(game.id);
    }
  } catch (err) {
    toast(t('app.import.saveSomeError', { error: err.message }), 6000);
  }
  const parts = [t('app.import.imported', { count: added.length })];
  if (repeated) parts.push(t('app.import.repeated', { count: repeated }));
  if (bad) parts.push(t('app.import.unreadable', { count: bad }));
  toast(parts.join(' · '), 6000);
  toggleHistory(true);
  if (analyze && added.length) analyzeAll(added);
}

// Analyzes several history games, one after another, without opening them
async function analyzeAll(ids) {
  if (S.batch || !ids.length) return;
  stopReview();
  engine.stop(); // frees the engine from the live analysis
  const batch = { ids, index: 0, finished: 0, total: ids.length, depth: +$('reviewDepth').value, stopped: false, cancel: null, current: null };
  S.batch = batch;
  S.live = {};
  refresh();
  renderBatch();
  renderHistory();
  for (; batch.index < ids.length && !batch.stopped; batch.index++) {
    try {
      await analyzeSaved(ids[batch.index], batch);
    } catch (err) {
      console.error(`[analyze all] ${ids[batch.index]}: ${err.message}`);
    }
    if (S.history.open) refreshHistory();
  }
  S.batch = null;
  renderBatch();
  toast(batch.stopped
    ? t('app.batch.stopped', { done: batch.finished, total: batch.total })
    : t('app.batch.finished', { count: batch.finished }), 7000);
  if (S.history.open) refreshHistory();
  S.live = {};
  refresh();
  if (S.view === 'practice') enterPractice();
}

async function analyzeSaved(id, batch) {
  const r = await fetch(`/api/games/${id}`);
  if (!r.ok) return; // it was deleted meanwhile
  let game = parseGame(await r.json());
  const pending = pendingAnalysis(game, batch.depth);
  batch.current = { game, done: 0, total: pending.length };
  renderBatch();
  if (pending.length) {
    const entries = await new Promise(resolve => {
      const out = [];
      batch.cancel = () => resolve(out);
      engine.review(pending.map(p => p.fen), batch.depth, res => {
        out.push({ fen: pending[res.index].fen, result: res });
        batch.current.done++;
        renderBatch();
      }, () => resolve(out));
    });
    batch.cancel = null;
    if (!entries.length) return;
    if (S.game.id === id) {
      // It is open: the analysis is added to the one on screen and saved from there
      S.game = recordAnalysis(S.game, entries, batch.depth);
      recomputeAnalysis();
      refresh();
      await saveNow();
      if (isFullyAnalyzed(S.game)) batch.finished++;
      return;
    }
    // Without changing the date: analyzing does not reorder the history
    game = recordAnalysis(game, entries, batch.depth, game.updatedAt);
  }
  const results = analysisResults(game);
  const full = results.every(Boolean);
  const a = results.some(Boolean) ? analyzeGame({ startFen: game.startFen, moves: replay(game), ratings: ratings(game) }, results, openingBook) : null;
  await putGame(withSummary(game, { accuracy: full ? a.accuracy : null, opening: a?.opening ?? null }));
  if (full) batch.finished++;
}

function stopBatch() {
  const b = S.batch;
  if (!b) return;
  b.stopped = true;
  engine.stop();
  b.cancel?.();
}

function renderBatch() {
  const el = $('batchBar'), b = S.batch;
  el.classList.toggle('hidden', !b);
  if (!b) return;
  const c = b.current;
  const part = c?.total ? c.done / c.total : 0;
  el.querySelector('.bar').style.width = `${((b.index + part) / b.total) * 100}%`;
  el.querySelector('.batch-text').textContent = t('app.batch.progress', { n: Math.min(b.index + 1, b.total), total: b.total })
    + (c ? ` · ${c.game.title || defaultTitle(c.game)}${c.total ? ` (${c.done}/${c.total})` : ''}` : '');
}

function openImport() {
  const d = $('importDialog');
  selectImportTab(importState.src);
  d.showModal();
}

function selectImportTab(src) {
  importState.src = src;
  document.querySelectorAll('#importTabs button').forEach(b => b.classList.toggle('active', b.dataset.src === src));
  $('importUser').classList.toggle('hidden', src === 'pgn');
  $('importPgn').classList.toggle('hidden', src !== 'pgn');
  if (src !== 'pgn') {
    $('userInput').value = storageGet(`user-${src}`) || '';
    $('gameList').innerHTML = '';
    importState.games = null;
    $('userInput').focus();
  } else {
    renderPgnCount();
    $('pgnInput').focus();
  }
}

const loadingRow = text => `<div class="loading">${esc(text)}</div>`;

async function searchGames(user) {
  user = user.replace(/^@+/, ''); // "@name" is a common way to write it; the sites want the bare name
  $('userInput').value = user;
  if (!user) return;
  const src = importState.src;
  storageSet(`user-${src}`, user);
  const list = $('gameList');
  importState.games = null;
  importState.user = user;
  importState.error = null;
  list.innerHTML = loadingRow(t('app.import.searching'));
  try {
    const r = await fetch(`/api/${src}/${encodeURIComponent(user)}`);
    let data = null;
    try { data = await r.json(); } catch { /* not JSON */ }
    if (!r.ok) throw Object.assign(new Error(String(r.status)), { body: data, status: r.status });
    importState.games = data;
  } catch (err) {
    // Kept as data, so a language change writes it again
    importState.error = err.body !== undefined ? { body: { ...err.body, user }, status: err.status } : { text: err.message };
  }
  renderGameList();
}

const SITE_OF_SOURCE = { chesscom: 'chess.com', lichess: 'Lichess' };

/** The PGN of a found game with its link, by which the history knows it is already there. */
const pgnWithLink = g => (/\[Link "/.test(g.pgn) || !g.url ? g.pgn : `[Link "${g.url}"]\n${g.pgn}`);

/** "Import all (N)": every found game into the history, without analyzing (the history offers that). */
function importAllFound() {
  const games = importState.games || [];
  if (!games.length) return;
  $('importDialog').close();
  importMany(games.map(pgnWithLink).join('\n\n'), { analyze: false });
}

// The list of found games (redrawn on a language change)
function renderGameList() {
  const list = $('gameList'), data = importState.games;
  const err = importState.error;
  if (err) { list.innerHTML = `<div class="notice error" role="alert">${esc(err.body !== undefined ? serverText(err.body, err.status) : err.text)}</div>`; return; }
  if (!data) return;
  if (!data.length) {
    list.innerHTML = `<div class="notice info" role="status">${esc(t('app.import.noneFound', { user: importState.user, site: SITE_OF_SOURCE[importState.src] }))}</div>`;
    return;
  }
  const lower = importState.user.toLowerCase();
  const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient', 'draw'];
  list.innerHTML = data.map((g, i) => {
    const me = g.white.name.toLowerCase() === lower ? g.white : g.black.name.toLowerCase() === lower ? g.black : null;
    const res = !me ? '' : me.result === 'win' ? 'win' : DRAWS.includes(me.result) ? 'draw' : 'loss';
    const speed = has(`app.import.speed.${g.speed}`) ? t(`app.import.speed.${g.speed}`) : g.speed;
    return `<button type="button" class="game-item ${res}" data-game="${i}">
      <div class="players">${t('chess.game.versus', {
        white: `${kingIcon('white')} ${esc(g.white.name)} <span class="r">(${esc(g.white.rating ?? '?')})</span>`,
        black: `${kingIcon('black')} ${esc(g.black.name)} <span class="r">(${esc(g.black.rating ?? '?')})</span>`,
      })}</div>
      <div class="res">${res ? esc(t(`app.import.result.${res}`)) : ''}</div>
      <div class="meta">${esc(speed)} · ${esc(dateText(new Date(g.date), true))}</div>
    </button>`;
  }).join('');
  list.insertAdjacentHTML('afterbegin', `<div class="found-row"><span>${esc(t('app.import.found', { count: data.length }))}</span>
    <button type="button" id="btnImportFound" data-icon="download" title="${esc(t('app.import.importFoundTip'))}">${esc(t('app.import.importFound', { count: data.length }))}</button></div>`);
}

async function loadImported(i) {
  const g = importState.games[i];
  const user = $('userInput').value.trim().toLowerCase();
  const orientation = g.black.name.toLowerCase() === user ? 'black' : 'white';
  $('importDialog').close();
  try {
    // The game's link tells whether it is already in the history
    if (await importPgn(pgnWithLink(g), { orientation })) startReview();
  } catch (err) {
    showError(t('app.errors.readGame', { error: err.message }));
  }
}

// How many games were pasted: with several, the buttons say all of them are imported
function renderPgnCount() {
  const text = $('pgnInput').value.trim();
  const n = text && !validateFen(text).ok ? splitPgn(text).length : 0;
  $('pgnCount').textContent = n > 1 ? t('app.import.count', { count: n }) : '';
  $('btnLoadPgn').textContent = n > 1 ? t('app.import.importAll', { count: n }) : t('app.import.loadReview');
  $('btnLoadPgnOnly').textContent = n > 1 ? t('app.import.importOnly') : t('app.import.loadOnly');
  if (!$('pgnFileName').dataset.file) $('pgnFileName').textContent = t('app.import.orPaste');
}

async function loadPgnFile(file) {
  if (!file) return;
  try {
    $('pgnInput').value = await file.text();
    $('pgnFileName').dataset.file = file.name;
    $('pgnFileName').textContent = file.name;
    renderPgnCount();
  } catch (err) {
    showError(t('app.errors.readFile', { error: err.message }));
  }
}

// The error under the PGN box is kept as a key, so a language change redraws it
let pgnErrorKey = null;
function pgnError(key) {
  pgnErrorKey = key || null;
  $('pgnError').textContent = key ? t(key) : '';
  $('pgnError').classList.toggle('hidden', !key);
}

async function loadPgnFromDialog(review) {
  const text = $('pgnInput').value.trim();
  pgnError(null);
  if (!text) return pgnError('app.import.pasteFirst');
  // Check it before closing, so a mistake can be fixed right there
  if (!validateFen(text).ok) {
    const bad = splitPgn(text).findIndex(p => { try { gameFromPgn(p); return false; } catch { return true; } });
    const n = splitPgn(text).length;
    if (n <= 1 && bad === 0) return pgnError('app.import.invalid');
  }
  if (!validateFen(text).ok && splitPgn(text).length > 1) {
    $('importDialog').close();
    return importMany(text, { analyze: review });
  }
  try {
    if (validateFen(text).ok) {
      $('importDialog').close();
      setGame(createGame({ startFen: text, source: 'custom' }), { ply: 0 });
      return;
    }
    $('importDialog').close();
    if (await importPgn(text) && review) startReview();
  } catch {
    $('importDialog').showModal();
    pgnError('app.import.invalid');
  }
}

// ---------------------------------------------------------------- Events
const desktop = window.desktop; // exposed by electron/preload.cjs; it does not exist in the browser
const PROJECT_URL = 'https://github.com/Arzatar/chess-helper';

document.querySelectorAll('.topbar .tabs button').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
$('btnFirst').onclick = () => navigate('first');
$('btnPrev').onclick = () => navigate('prev');
$('btnNext').onclick = () => navigate('next');
$('btnLast').onclick = () => navigate('last');
$('btnFlip').onclick = () => {
  if (S.view === 'practice') { S.practice.flipped = !S.practice.flipped; return updateBoard(); }
  S.orientation = S.orientation === 'white' ? 'black' : 'white';
  refresh();
};

function setEngine(on) {
  if (on && keyHides()) {
    $('engineToggle').checked = S.engineOn;
    return toast(t('app.keyReview.engineWaits'));
  }
  S.engineOn = $('engineToggle').checked = on;
  S.live = {};
  if (!on) stopEngine();
  refresh();
}
$('engineToggle').onchange = e => setEngine(e.target.checked);
$('btnEngineOn').onclick = () => { setEngine(true); $('engineToggle').focus(); };
$('arrowsToggle').onchange = e => setSetting('engineArrows', e.target.checked);

$('pvLines').addEventListener('click', e => {
  const mv = e.target.closest('.mv');
  if (!mv) return;
  const line = S.live.lines[+mv.dataset.line];
  if (line) playLine(line.pv.slice(0, +mv.dataset.idx + 1));
});

$('btnReview').onclick = startReview;
$('btnReviewCancel').onclick = () => {
  if (!S.review?.running) return;
  stopReview(); // what was analyzed so far is kept
  recomputeAnalysis();
  refresh();
  toast(t('app.review.cancelled'));
  $('btnReview').focus();
};
$('reviewDepth').onchange = e => { setSetting('analysisDepth', +e.target.value); renderReviewButton(); };
$('btnImport').onclick = openImport;
$('gameTitle').onchange = e => renameCurrent(e.target.value);
$('gameTitle').onkeydown = e => {
  if (e.key === 'Enter') e.target.blur();
  if (e.key === 'Escape') { e.target.value = S.game.title || defaultTitle(S.game); e.target.blur(); }
};
$('gameTitle').onfocus = e => e.target.select();
$('btnCopyPgn').onclick = async () => {
  try { await navigator.clipboard.writeText(buildPgn()); toast(t('app.moves.copied')); } catch { showError(t('app.moves.copyError')); }
};

$('moveList').addEventListener('click', e => {
  const m = e.target.closest('[data-ply]');
  if (m) gotoPly(+m.dataset.ply);
});
// The move list is one tab stop: the arrow keys walk it (the global handler), Enter opens a move
$('moveList').addEventListener('keydown', e => {
  const m = e.target.closest('[data-ply]');
  if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); gotoPly(+m.dataset.ply); }
});
$('variation').addEventListener('click', e => {
  if (e.target.id === 'btnExitVar') return leaveVariation();
  const m = e.target.closest('[data-vply]');
  if (m) { S.variation.ply = +m.dataset.vply; refresh(); }
});
$('btnStartImport').onclick = openImport;
$('btnStartBot').onclick = startWithBot;
$('btnStartSetup').onclick = startWithSetup;
$('whatsNewClose').onclick = closeWhatsNew;
$('tipClose').onclick = () => tipSeen(tipNow);
$('summaryCard').addEventListener('toggle', e => { if (e.target.id === 'clsLegend') S.legendOpen = e.target.open; }, true);
$('btnModeNotice').onclick = () => {
  if ($('modeNotice').dataset.mode === 'variation') leaveVariation();
  else navigate('last');
};
$('graph').addEventListener('click', e => {
  tipSeen('chart');
  const n = S.game.moves.length;
  if (n) gotoPly(Math.round((e.offsetX / e.currentTarget.clientWidth) * n));
});

// Game: sides and play buttons
$('sideW').onchange = e => changeSide('w', e.target.value);
$('sideB').onchange = e => changeSide('b', e.target.value);
$('btnHint').onclick = () => {
  if (S.batch) return BATCH_BUSY();
  if (!S.bot.hint) S.live = {}; // the first step asks the engine
  S.bot.hint = Math.min(3, (S.bot.hint || 0) + 1);
  refresh();
};
$('btnUndo').onclick = undoMove;
$('btnResign').onclick = resign;
$('btnPlayAgain').onclick = playAgain;
$('btnOtherGame').onclick = () => switchView('new');
$('btnPause').onclick = () => { S.bot.paused = !S.bot.paused; if (S.bot.paused) { S.bot.token++; S.bot.thinking = false; } refresh(); maybeBotMove(); };

// Play: who plays each side
$('newSideW').onchange = e => { S.setup.w = e.target.value; renderNewGame(); };
$('newSideB').onchange = e => { S.setup.b = e.target.value; renderNewGame(); };
$('btnSwapSides').onclick = () => { [S.setup.w, S.setup.b] = [S.setup.b, S.setup.w]; renderNewGame(); };
$('btnRandomSides').onclick = () => { if (Math.random() < 0.5) [S.setup.w, S.setup.b] = [S.setup.b, S.setup.w]; renderNewGame(); };
$('eloSlider').oninput = e => { S.setup.customElo = +e.target.value; $('eloValue').textContent = S.setup.customElo; renderNewGame(); };
$('btnStart').onclick = startNewGame;

// Setting up the board: a piece button chooses the piece (brush; also with the keyboard); dragging
// it puts it where you drop it
for (const id of ['paletteW', 'paletteB']) {
  const start = e => {
    const p = e.target.closest('.palette-btn');
    if (!p || !S.edit) return;
    if (e.cancelable) e.preventDefault();
    cg.dragNewPiece({ role: p.dataset.role, color: p.dataset.color }, e, true);
  };
  $(id).addEventListener('mousedown', start);
  $(id).addEventListener('touchstart', start, { passive: false });
  $(id).addEventListener('click', e => {
    const p = e.target.closest('.palette-btn');
    if (!p || !S.edit) return;
    const b = S.edit.brush;
    const same = b?.role === p.dataset.role && b?.color === p.dataset.color;
    setBrush(same ? null : { role: p.dataset.role, color: p.dataset.color });
  });
}
$('btnEraser').onclick = () => setBrush(S.edit.brush === 'eraser' ? null : 'eraser');
$('btnHand').onclick = () => setBrush(null);
$('btnEditStart').onclick = () => loadEditParts({ board: START_BOARD, turn: 'w', castling: 'KQkq' });
$('btnEditClear').onclick = () => loadEditParts({ board: KINGS_ONLY, turn: S.edit.turn, castling: '' });
$('btnEditFromGame').onclick = () => {
  const node = S.variation ? current() : { fen: mainFen(S.ply) };
  loadEditParts(parseFenParts(node.fen));
  toast(t('app.editor.copied'));
};
$('editTurn').onchange = e => { S.edit.turn = e.target.value; refresh(); renderEditor(); };
$('editCastling').addEventListener('change', e => {
  const r = e.target.dataset.right;
  if (!r) return;
  if (e.target.checked) S.edit.off.delete(r); else S.edit.off.add(r);
  renderEditor();
});
$('btnFenApply').onclick = () => {
  const parts = parseFenParts($('editFen').value);
  if (!parts) return toast(t('app.editor.badFen'));
  $('editFen').blur();
  loadEditParts(parts);
};
$('editFen').onkeydown = e => { if (e.key === 'Enter') $('btnFenApply').click(); };

// History
$('btnHistory').onclick = () => toggleHistory();
$('historyClose').onclick = () => toggleHistory(false);
$('historyBackdrop').onclick = () => toggleHistory(false);
$('historySearch').oninput = e => { S.history.filter = e.target.value; renderHistory(); };
$('historyList').addEventListener('click', e => {
  const item = e.target.closest('[data-id]');
  if (!item) return;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'practice') practiceGame(item.dataset.id);
  else if (act === 'delete') deleteSaved(item.dataset.id);
  else if (act === 'rename') startHistoryRename(item);
  else if (e.target.closest('.h-rename')) return;
  else openSaved(item.dataset.id);
});

// Import
$('importTabs').addEventListener('click', e => { const b = e.target.closest('[data-src]'); if (b) selectImportTab(b.dataset.src); });
$('importClose').onclick = () => $('importDialog').close();
$('userForm').onsubmit = e => { e.preventDefault(); const u = $('userInput').value.trim(); if (u) searchGames(u); };
$('gameList').addEventListener('click', e => {
  if (e.target.closest('#btnImportFound')) return importAllFound();
  const g = e.target.closest('[data-game]');
  if (g) loadImported(+g.dataset.game);
});
$('btnLoadPgn').onclick = () => loadPgnFromDialog(true);
$('btnLoadPgnOnly').onclick = () => loadPgnFromDialog(false);
$('pgnInput').addEventListener('input', () => { renderPgnCount(); pgnError(null); });
$('btnPgnFile').onclick = () => $('pgnFile').click();
$('pgnFile').onchange = e => { loadPgnFile(e.target.files[0]); e.target.value = ''; };
$('btnBatchStop').onclick = stopBatch;

/** Ctrl+O: the Import dialog on its PGN tab, with the file picker open. */
function openPgnFile() {
  if (!$('importDialog').open) openImport();
  selectImportTab('pgn');
  $('pgnFile').click();
}

// ---------------------------------------------------------------- Settings page
// Every option applies at once and is saved; "Reset" puts it back to its default (design.md §5.9).
let settingsCat = 'general';

function setSetting(key, value) {
  const before = settings;
  stored = Settings.change(stored, key, value);
  settings = Settings.resolve(stored);
  applySettings(before);
  return persistSettings();
}

function resetSetting(key) {
  const before = settings;
  stored = Settings.reset(stored, key);
  settings = Settings.resolve(stored);
  applySettings(before);
  return persistSettings();
}

// "Reset all", with Undo right after
function resetAllSettings() {
  const before = settings, previous = stored;
  stored = Settings.resetAll(stored);
  settings = Settings.resolve(stored);
  applySettings(before);
  persistSettings();
  toast(t('app.settings.resetAllDone'), 8000, {
    label: t('common.undo'), undo: true,
    run: () => {
      const now = settings;
      stored = previous;
      settings = Settings.resolve(stored);
      applySettings(now);
      persistSettings();
    },
  });
}

/** Puts in use what changed between `before` and the current settings. */
function applySettings(before) {
  const changed = key => before[key] !== settings[key];
  if (changed('theme') || changed('board') || changed('reduceMotion')) applyAppearance();
  if (changed('squareCoords') || changed('animation') || changed('reduceMotion')) applyBoardOptions();
  if (changed('multipv') || changed('liveDepth')) {
    S.multipv = settings.multipv;
    S.liveDepth = settings.liveDepth || null;
    scheduleLive();
  }
  if (changed('engineArrows')) { $('arrowsToggle').checked = settings.engineArrows; updateShapes(); }
  if (changed('analysisDepth') && !S.review?.running) { $('reviewDepth').value = String(settings.analysisDepth); renderReviewButton(); }
  if (changed('maxCpu')) engine.setMaxCpu(settings.maxCpu);
  if (changed('singleKeys')) renderShortcuts();
  if (changed('soundVolume')) sounds.setLevel(settings.soundVolume);
  if (changed('notation')) { setNotation(settings.notation); refresh(); renderPractice(); }
  if (changed('language')) setLanguage(settings.language); // redraws every text (onLanguageChange)
  renderSettings();
}

// A short opening in the chosen notation, next to the option
const NOTATION_EXAMPLE = [['1.', 'e4'], ['', 'e5'], ['2.', 'Nf3'], ['', 'Nc6'], ['3.', 'Bb5'], ['', 'Qe7'], ['4.', 'O-O']];

function openSettings(cat = null) {
  if (cat) settingsCat = cat;
  toggleHelp(false);
  $('settingsSearch').value = '';
  renderSettings();
  if (!$('settingsDialog').open) $('settingsDialog').showModal();
  if (cat) document.querySelector(`#settingsNav [data-cat="${cat}"]`).focus();
  else $('settingsSearch').focus();
}

/** The controls show the settings in use; Reset only where an option is not at its default. */
function renderSettings() {
  for (const el of $('settingsDialog').querySelectorAll('[data-setting]')) {
    const key = el.dataset.setting;
    const value = settings[key];
    el.querySelectorAll(`input[name="${key}"]`).forEach(input => {
      input.checked = input.type === 'checkbox' ? !!value : input.value === String(value);
    });
    const reset = el.querySelector('.setting-reset');
    if (!reset) continue;
    const atDefault = Settings.isDefault(stored, key);
    reset.classList.toggle('at-default', atDefault);
    reset.disabled = atDefault;
    const name = el.querySelector('legend, .setting-label')?.textContent.trim() || key;
    reset.setAttribute('aria-label', t('app.settings.resetLabel', { option: name }));
    reset.title = t('app.settings.resetTip');
  }
  $('notationExample').innerHTML = NOTATION_EXAMPLE.map(([n, san]) => (n ? `${n} ${sanHtml(san)}` : sanHtml(san))).join(' ');
  $('aboutVersion').textContent = status?.version ? t('app.settings.version', { version: status.version }) : 'Chess Helper';
  $('aboutEngine').textContent = status ? t('app.settings.engineInfo', { engine: status.engine }) : '';
  renderSettingsView();
}

// Without a search: the chosen category. With one: every option that matches, in any category,
// comparing without accents or capitals ("animacion" finds "Animación").
const fold = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function renderSettingsView() {
  const query = fold($('settingsSearch').value.trim());
  $('settingsNav').classList.toggle('searching', !!query);
  document.querySelectorAll('#settingsNav [data-cat]').forEach(b => b.setAttribute('aria-current', String(!query && b.dataset.cat === settingsCat)));
  let found = 0;
  for (const group of document.querySelectorAll('#settingsContent .settings-group')) {
    const heading = group.querySelector('h3').textContent;
    let shown = 0;
    for (const setting of group.querySelectorAll('.setting')) {
      const match = !query || fold(`${heading} ${setting.textContent}`).includes(query);
      setting.classList.toggle('hidden-by-search', !match);
      if (match) shown++;
    }
    const visible = query ? shown > 0 : group.dataset.cat === settingsCat;
    group.classList.toggle('hidden-by-search', !visible);
    if (visible) found += shown;
  }
  $('settingsEmpty').classList.toggle('hidden', !query || found > 0);
  $('settingsEmpty').textContent = query && !found ? t('app.settings.noMatch', { query: $('settingsSearch').value.trim() }) : '';
}

$('btnSettings').onclick = () => openSettings();
$('settingsClose').onclick = () => $('settingsDialog').close();
$('settingsSearch').oninput = renderSettingsView;
$('settingsDialog').addEventListener('change', e => {
  const input = e.target;
  const key = input.name;
  if (!key || !(key in Settings.OPTIONS) || !input.closest('[data-setting]')) return;
  setSetting(key, Settings.parseValue(key, input.type === 'checkbox' ? input.checked : input.value));
});
$('settingsDialog').addEventListener('click', e => {
  const reset = e.target.closest('[data-reset]');
  if (reset) { resetSetting(reset.dataset.reset); return; }
  const cat = e.target.closest('#settingsNav [data-cat]');
  if (cat) {
    settingsCat = cat.dataset.cat;
    $('settingsSearch').value = '';
    renderSettingsView();
    $('settingsContent').scrollTop = 0;
  }
});
// Arrow keys move between the categories
$('settingsNav').addEventListener('keydown', e => {
  const buttons = [...$('settingsNav').querySelectorAll('[data-cat]')];
  const i = buttons.indexOf(document.activeElement);
  if (i < 0 || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  const next = buttons[(i + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length];
  next.focus();
  next.click();
});
$('btnResetAll').onclick = resetAllSettings;
$('btnAboutCheck').onclick = () => checkUpdatesNow();
$('btnAboutLogs').onclick = () => desktop?.openLogs();
$('btnAboutProject').onclick = () => openProject();
$('btnAboutCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(diagnostics()); toast(t('app.settings.diagnosticsCopied')); } catch { showError(t('app.settings.diagnosticsError')); }
};

// Diagnostic information for a bug report (in English, like the logs): versions, processor, memory
// and the settings; no games and no names.
function diagnostics() {
  const r = resources || {};
  const v = desktop?.versions;
  return [
    `Chess Helper ${status?.version ?? '?'}${desktop ? ' (desktop app)' : ' (browser)'}`,
    `Engine: ${status?.engine ?? '?'} · hash ${status?.hash ?? '?'} MB · connected: ${engine.ws.readyState === WebSocket.OPEN}`,
    `Processor: ${r.ncpu ?? '?'} threads · limit ${Math.round((r.maxShare ?? settings.maxCpu) * 100)}% (cap ${r.cap ?? '?'}) · free now ${r.threads ?? '?'} · other programs ${r.otherPct ?? '?'}%`,
    `Memory free: ${r.freeMB ?? '?'} MB`,
    `Settings: ${JSON.stringify(stored)}`,
    `Theme in use: ${Settings.themeFor(settings.theme, darkQuery.matches)} · Windows dark: ${darkQuery.matches} · reduce motion: ${motionQuery.matches}`,
    `Window: ${innerWidth}×${innerHeight} · zoom ${devicePixelRatio}`,
    v ? `Electron ${v.electron} · Chrome ${v.chrome} · Node ${v.node}` : `Browser: ${navigator.userAgent}`,
    `Platform: ${navigator.userAgentData?.platform || navigator.platform}`,
  ].join('\n');
}

// ---------------------------------------------------------------- Keyboard shortcuts sheet (? or Ctrl+/)
// Keys are the same in both languages; only the names of a few keys and the actions are translated.
const SHORTCUTS = [
  { keys: [['←'], ['→']], what: 'prevNext' },
  { keys: [['↑'], ['↓'], ['home'], ['end']], what: 'startEnd' },
  { keys: [['wheel']], what: 'wheel' },
  { keys: [['F']], what: 'flip', single: true },
  { keys: [['H']], what: 'history', single: true },
  { keys: [['L']], what: 'engine', single: true },
  { keys: [['X']], what: 'threat', single: true },
  { keys: [['ctrl', 'F']], what: 'search' },
  { keys: [['ctrl', 'Z']], what: 'undo' },
  { keys: [['ctrl', 'O']], what: 'openFile' },
  { keys: [['ctrl', ',']], what: 'settings' },
  { keys: [['?'], ['ctrl', '/']], what: 'sheet' },
  { keys: [['esc']], what: 'escape' },
  { keys: [['ctrl', '+'], ['ctrl', '−'], ['ctrl', '0']], what: 'zoom' },
];
const NAMED_KEYS = ['home', 'end', 'esc', 'ctrl', 'wheel'];

function renderShortcuts() {
  const keyText = k => esc(NAMED_KEYS.includes(k) ? t(`app.shortcuts.key.${k}`) : k);
  $('shortcutsTable').innerHTML = SHORTCUTS.map(s => `<tr${s.single && !settings.singleKeys ? ' class="off"' : ''}>
    <td>${s.keys.map(combo => combo.map(k => `<kbd>${keyText(k)}</kbd>`).join('+')).join(' ')}</td>
    <td>${esc(t(`app.shortcuts.rows.${s.what}`))}${s.single && !settings.singleKeys ? ` <span class="hint">${esc(t('app.shortcuts.offNow'))}</span>` : ''}</td></tr>`).join('');
  $('shortcutsNote').textContent = t(settings.singleKeys ? 'app.shortcuts.note' : 'app.shortcuts.noteOff');
}

function openShortcuts() {
  toggleHelp(false);
  renderShortcuts();
  if (!$('shortcutsDialog').open) $('shortcutsDialog').showModal();
}
$('shortcutsClose').onclick = () => $('shortcutsDialog').close();

// ---------------------------------------------------------------- Help menu
// A labeled menu next to the app's name: arrow keys move, Esc closes and returns to the button.
const helpItems = () => [...$('helpMenu').querySelectorAll('[role="menuitem"]')].filter(b => getComputedStyle(b).display !== 'none');

function toggleHelp(open = $('helpMenu').classList.contains('hidden'), focusItem = 0) {
  const wasOpen = !$('helpMenu').classList.contains('hidden');
  $('helpMenu').classList.toggle('hidden', !open);
  $('btnHelp').setAttribute('aria-expanded', String(open));
  if (open) helpItems().at(focusItem)?.focus();
  else if (wasOpen && $('helpMenu').contains(document.activeElement)) $('btnHelp').focus();
}

const openProject = () => (desktop ? desktop.openProject() : window.open(PROJECT_URL, '_blank', 'noopener'));

function helpAction(act) {
  toggleHelp(false);
  if (act === 'shortcuts') openShortcuts();
  if (act === 'about') openSettings('about');
  if (act === 'check') checkUpdatesNow();
  if (act === 'logs') desktop?.openLogs();
  if (act === 'project') openProject();
}

$('btnHelp').onclick = e => { e.stopPropagation(); toggleHelp(); };
$('btnHelp').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    e.stopPropagation();
    toggleHelp(true, e.key === 'ArrowDown' ? 0 : -1);
  }
});
$('helpMenu').onclick = e => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act) helpAction(act);
};
$('helpMenu').addEventListener('keydown', e => {
  const items = helpItems();
  const i = items.indexOf(document.activeElement);
  const go = n => { e.preventDefault(); items[(n + items.length) % items.length].focus(); };
  if (e.key === 'ArrowDown') go(i + 1);
  else if (e.key === 'ArrowUp') go(i - 1);
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(items.length - 1);
  else if (e.key === 'Escape') { e.preventDefault(); toggleHelp(false); }
  else if (e.key === 'Tab') toggleHelp(false);
  else return;
  e.stopPropagation(); // the game's arrow keys do not move while the menu is open
});
document.addEventListener('click', e => { if (!e.target.closest('.help-menu')) toggleHelp(false); });

// A language change redraws everything that has text, without reloading
onLanguageChange(() => {
  applyStaticTexts();
  refresh();
  renderHistory();
  if (S.view === 'new') renderNewGame();
  renderPractice();
  relocalizePractice();
  renderBatch();
  renderGameList();
  renderPgnCount();
  if (pgnErrorKey) pgnError(pgnErrorKey);
  renderStatus();
  renderUpdate(lastUpdate);
  renderSettings();
  renderShortcuts();
});
$('btnPracticeHint').onclick = practiceHint;
$('btnPracticeSolution').onclick = showPracticeSolution;
$('btnPracticeReset').onclick = resetPracticeProgress;
$('btnPracticeUndoReset').onclick = undoPracticeReset;
$('btnPracticeAllGames').onclick = () => practiceGame(null);
$('btnPracticeNext').onclick = nextExercise;
$('btnPracticeSkip').onclick = nextExercise;
$('btnPracticeRetry').onclick = () => startExercise(S.practice.cur?.ex);
$('btnPracticeImport').onclick = openImport;
$('btnPracticeAnalyze').onclick = () => analyzeAll(S.history.list.filter(needsAnalysis).map(e => e.id));
$('btnPracticeAhead').onclick = () => { S.practice.ahead = true; nextExercise(); };
$('btnPracticeOpen').onclick = openExerciseGame;
$('practiceFilter').addEventListener('click', e => {
  const b = e.target.closest('[data-group]');
  if (!b || b.dataset.group === S.practice.group) return;
  S.practice.group = b.dataset.group;
  S.practice.ahead = false;
  nextExercise();
});
$('btnAnalyzeMissing').onclick = () => analyzeAll(S.history.list.filter(needsAnalysis).map(e => e.id));

// ---------------------------------------------------------------- Keyboard and mouse wheel (design.md §8)
// Ctrl+Z: the Undo of the notice on screen, else the last move of your own game
function ctrlZ() {
  if (undoFromToast()) return;
  if (S.view === 'game' && !S.edit && canOverwrite(S.game) && S.game.moves.length && !S.bot.thinking) undoMove();
}

const anyDialogOpen = () => [...document.querySelectorAll('dialog')].some(d => d.open);
const isTyping = el => el.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable="true"]');

document.addEventListener('keydown', e => {
  const typing = isTyping(e.target);
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === ',') { e.preventDefault(); openSettings(); return; }
    if (anyDialogOpen()) return;
    if (key === 'f') { e.preventDefault(); searchHistory(); } else if (key === 'o') { e.preventDefault(); openPgnFile(); } else if (key === '/') { e.preventDefault(); openShortcuts(); } else if (key === 'z' && !typing && !e.shiftKey) { e.preventDefault(); ctrlZ(); }
    return;
  }
  if (e.key === 'Escape' && S.history.open && !anyDialogOpen() && !e.target.matches('.h-rename')) { e.preventDefault(); return toggleHistory(false); }
  if (typing || anyDialogOpen() || e.altKey) return;
  if (e.key === 'Enter' && S.view === 'game' && !e.target.closest('button, a, summary, [role="button"], .move-list, .history')) {
    const main = keyReviewShown() && $('keyReviewButtons').querySelector('button.primary');
    if (main) { e.preventDefault(); main.click(); return; }
  }
  if (e.key === 'Escape') {
    toggleHelp(false);
    if (S.edit?.brush) return setBrush(null);
    if (S.variation && S.view === 'game') return leaveVariation();
    return;
  }
  const keys = { ArrowLeft: 'prev', ArrowRight: 'next', ArrowUp: 'first', ArrowDown: 'last', Home: 'first', End: 'last' };
  if (keys[e.key] && S.view === 'game') { e.preventDefault(); navigate(keys[e.key]); return; }
  // Single-key shortcuts (they can be turned off in Settings › Accessibility); "?" is read from the
  // typed character, so it works with any keyboard layout
  if (!settings.singleKeys || e.target.closest('.history-item .h-rename')) return;
  const key = e.key.toLowerCase();
  if (e.key === '?') { e.preventDefault(); openShortcuts(); } else if (key === 'f') $('btnFlip').click();
  else if (key === 'h') { e.preventDefault(); toggleHistory(); } else if (key === 'l' && S.view === 'game' && !S.edit) setEngine(!S.engineOn);
  else if (key === 'x' && S.view === 'game' && !S.edit) toggleThreat();
});
document.querySelector('.board-wrap').addEventListener('wheel', e => {
  if (S.view !== 'game') return;
  e.preventDefault();
  tipSeen('wheel');
  navigate(e.deltaY > 0 ? 'next' : 'prev');
}, { passive: false });
window.addEventListener('resize', () => renderGraph());
// So the last changes are not lost when the window closes
window.addEventListener('beforeunload', () => {
  if (!saveTimer || !worthSaving(S.game)) return;
  const record = withSummary(S.game, { accuracy: isFullyAnalyzed(S.game) && S.analysis ? S.analysis.accuracy : null, opening: S.analysis?.opening ?? null });
  fetch(`/api/games/${S.game.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record), keepalive: true });
});
// "Follow Windows": the theme and the motion change when Windows changes them
darkQuery.addEventListener('change', () => { if (settings.theme === 'system') applyAppearance(); });
motionQuery.addEventListener('change', () => { applyAppearance(); applyBoardOptions(); });

// ---------------------------------------------------------------- Engine status in words
// One word in the title bar (design.md §5.1): Connecting, Ready, Analyzing, Paused or Offline;
// the details (threads, what other programs use) in its tooltip and in Settings › Performance.
let resources = null;
let everConnected = false;

function engineState() {
  if (engine.ws.readyState !== WebSocket.OPEN) return everConnected ? 'offline' : 'connecting';
  if (S.review?.running || S.batch || S.bot.thinking || (S.live.fen && !S.live.done)) return 'analyzing';
  if (!S.engineOn) return 'paused';
  return 'ready';
}

function renderStatus() {
  const el = $('engineStatus');
  const state = engineState();
  el.dataset.state = state;
  $('engineStatusText').textContent = t(`app.status.${state}`);
  const r = resources;
  const details = r && state !== 'offline' && state !== 'connecting'
    ? t('app.status.resources', {
      engine: status?.engine ?? 'Stockfish',
      use: r.own ? t('app.status.using', { n: formatNumber(r.own, Number.isInteger(r.own) ? 0 : 1) }) : t('app.status.idle'),
      threads: r.threads, ncpu: r.ncpu, pct: percent(r.otherPct / 100),
    })
    : '';
  el.title = [t(`app.status.tip.${state}`), details].filter(Boolean).join('\n');
  $('engineDetails').textContent = details;
}

engine.onStatus = ok => {
  if (!ok) stopBatch();
  if (ok) {
    everConnected = true;
    // The processor limit chosen in Settings (left as it is when never chosen: the server's own)
    if ('maxCpu' in stored) engine.setMaxCpu(settings.maxCpu);
    S.live = {};
    scheduleLive();
    maybeBotMove();
  }
  renderStatus();
};
engine.onResources = r => { resources = r; renderStatus(); };

// ---------------------------------------------------------------- Desktop app: updates
// The update downloads by itself in the background; when it is ready a green button appears next
// to the window buttons, and only when it is pressed is it installed and the app reopens.
let lastUpdate = null;

// Width of the Windows buttons (minimize, maximize, close), so nothing is covered by them
function fitTitlebar() {
  const wco = navigator.windowControlsOverlay;
  const r = wco?.visible ? wco.getTitlebarAreaRect() : null;
  if (r?.width) document.documentElement.style.setProperty('--controls-w', `${Math.max(0, window.innerWidth - r.x - r.width)}px`);
}

function renderUpdate(u) {
  lastUpdate = u;
  const btn = $('btnUpdate');
  const ready = u?.state === 'ready';
  btn.classList.toggle('hidden', !ready);
  if (ready) btn.title = t('app.update.readyTip', { version: u.version });
}

async function installUpdate() {
  const btn = $('btnUpdate');
  btn.disabled = true;
  toast(t('app.update.installing'), 15000);
  await saveNow(); // so the open game is not lost
  if (!(await desktop.installUpdate())) {
    btn.disabled = false;
    showError(t('app.update.installError'));
  }
}

async function checkUpdatesNow() {
  if (!desktop) return toast(t('app.update.unavailable'), 6000);
  toast(t('app.update.checking'), 15000);
  const u = await desktop.checkUpdates();
  const key = u.state === 'none' && !status?.version ? 'none' : u.state === 'none' ? 'noneVersion' : u.state;
  toast(has(`app.update.state.${key}`) ? t(`app.update.state.${key}`, { version: u.version ?? status?.version }) : t('app.update.unavailable'), 6000);
}

if (desktop) {
  document.body.classList.add('desktop');
  fitTitlebar();
  navigator.windowControlsOverlay?.addEventListener('geometrychange', fitTitlebar);
  window.addEventListener('resize', fitTitlebar);
  desktop.updateState().then(renderUpdate).catch(() => {});
  desktop.onUpdate(renderUpdate);
  $('btnUpdate').onclick = installUpdate;
}

// ---------------------------------------------------------------- Start
fetch('/data/openings.json').then(r => r.json()).then(b => {
  openingBook = b;
  recomputeAnalysis();
  refresh();
}).catch(() => {});

fetch('/api/status').then(r => r.json()).then(s => {
  status = s;
  resources = s.resources;
  $('engineName').textContent = s.engine;
  if (s.version) $('appVersion').textContent = `v${s.version}`;
  checkWhatsNew(s.version);
  $('eloSlider').max = s.eloMax;
  renderStatus();
  renderSettings();
}).catch(() => {});

$('arrowsToggle').checked = settings.engineArrows;
$('reviewDepth').value = String(settings.analysisDepth);
fetchHistory(); // "Start here" needs to know whether there is any game
recomputeAnalysis();
refresh();
renderSettings();
renderShortcuts();
if (settings.lastView !== 'game') switchView(settings.lastView); // the view of the last session

// One-time tip for people who knew the brown board: the board is blue now, and how to go back
if (!stored.boardTipSeen) {
  if (!('board' in stored)) {
    toast(t('app.tips.blueBoard'), 15000, { label: t('app.tips.boardSettings'), run: () => openSettings('board') });
  }
  setSetting('boardTipSeen', true);
}
