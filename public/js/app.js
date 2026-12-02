import { Chess, validateFen } from 'chess.js';
import { Chessground } from 'chessground';
import { EngineClient } from './engine.js';
import { winPct, formatScore, analyzeGame, CLASSES, CLASS_ORDER } from './eval.js';
import { classIcon } from './icons.js';
import { formatNumber, formatEval } from './format.js';
import { t, setLanguage, language, onLanguageChange, LANGUAGES } from './i18n.js';
import { explainMove } from './explain.js';
import {
  createGame, addMove, undoMoves, setSide, setResult, setTitle, replay, fenAt, canOverwrite,
  recordAnalysis, pendingAnalysis, analysisResults, isFullyAnalyzed, withSummary, parseGame,
  defaultTitle, sideName, importKey, playedDate, endReason, botSide, HUMAN, START_FEN, gameClocks,
} from './game.js';
import { splitPgn, gameFromPgn, ownerOf, colorOf } from './import.js';
import { exercisesFrom, dedupe, judge, KINDS, recordAttempt, countStatus, inGroup, pickNext } from './practice.js';
import { parseTimeControl, moveTimes, clocksAt, formatClock, formatSpent, pressureLimits } from './clock.js';
import { possibleCastling, buildFen, positionProblems, parseFenParts, pieceBudget, MAX_EXTRA, START_BOARD } from './position.js';

const $ = id => document.getElementById(id);

// ---------------------------------------------------------------- Language and settings
// Settings live on the server (settings.json in the data folder), so they survive updates and the
// desktop shell can read them too. Loaded before anything is drawn.
let settings = { language: 'en' };
try { settings = { ...settings, ...(await (await fetch('/api/settings')).json()) }; } catch { /* defaults */ }
setLanguage(settings.language);

/** Fills the fixed texts of index.html: data-i18n (text) and data-i18n-<attribute> (title, aria-label, placeholder). */
function applyStaticTexts(root = document) {
  document.documentElement.lang = language();
  root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  const ATTRS = { title: 'i18nTitle', 'aria-label': 'i18nAriaLabel', placeholder: 'i18nPlaceholder' };
  for (const [attr, data] of Object.entries(ATTRS)) {
    root.querySelectorAll(`[data-i18n-${attr}]`).forEach(el => el.setAttribute(attr, t(el.dataset[data])));
  }
}
applyStaticTexts();

async function saveSettings(changes) {
  settings = { ...settings, ...changes };
  try {
    const r = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
    if (!r.ok) throw new Error(r.status);
  } catch (err) {
    showError(t('app.settings.saveError', { error: err.message }));
  }
}

function openSettings() {
  document.querySelectorAll('#settingsDialog input[name="language"]').forEach(r => { r.checked = r.value === language(); });
  $('settingsDialog').showModal();
}

const engine = new EngineClient();
let status = null; // datos de /api/status
let openingBook = null; // base de aperturas (Libro), se carga al iniciar

const BOTS = [
  { name: 'Pipo',      elo: 400,   avatar: '🐣', desc: 'Recién aprendió a mover las piezas.' },
  { name: 'Lola',      elo: 700,   avatar: '🐢', desc: 'Deja piezas colgando con frecuencia.' },
  { name: 'Bruno',     elo: 1000,  avatar: '🦊', desc: 'Conoce lo básico, pero se distrae.' },
  { name: 'Clara',     elo: 1350,  avatar: '🦉', desc: 'Jugadora de club en formación.' },
  { name: 'Diego',     elo: 1650,  avatar: '🐺', desc: 'Sólido en aperturas y táctica.' },
  { name: 'Elena',     elo: 1950,  avatar: '🦅', desc: 'Fuerte jugadora de torneo.' },
  { name: 'Fausto',    elo: 2250,  avatar: '🐉', desc: 'Nivel de maestro.' },
  { name: 'Magna',     elo: 2700,  avatar: '👑', desc: 'Nivel de gran maestro de élite.' },
  { name: 'Stockfish', elo: 'max', avatar: '🤖', desc: 'Fuerza máxima. Suerte.' },
];
const customBot = elo => ({ name: 'Bot', elo, avatar: '⚙️', desc: `Bot personalizado de ${elo} de Elo.` });

// ---------------------------------------------------------------- Estado
const S = {
  view: 'game',          // 'game' (jugar y analizar) | 'new' (armar el tablero y elegir quién juega)
  orientation: 'white',
  game: createGame(),    // la Partida actual (ver partida.js): fuente de verdad de jugadas y análisis
  ply: 0,                // posición que se está viendo en la línea principal
  variation: null,       // { basePly, moves: [], ply } — exploración que no modifica la partida
  review: null,          // análisis en curso: { depth, total, done, running }
  analysis: null,        // resultado de analyzeGame sobre lo analizado: { info, accuracy, opening }
  live: {},              // análisis en vivo: { fen, multipv, depth, lines, done }
  engineOn: true,
  multipv: 3,
  liveDepth: 30,
  bot: { thinking: false, token: 0, hint: false, paused: false },
  setup: { w: 'human', b: 'bot:3', customElo: 1500, position: null }, // panel "Nueva partida" (position: el tablero armado)
  edit: null,            // tablero en edición: { board, turn, off (enroques desmarcados), brush (pieza a poner | 'eraser' | null) }
  history: { open: false, list: [], filter: '' },
  practice: { list: null, progress: null, group: 'all', cur: null, loading: false }, // pestaña Practicar
  batch: null,           // análisis de varias partidas del historial: { ids, index, done, total, depth, stopped, cancel }
};

// ---------------------------------------------------------------- Utilidades de ajedrez
const uciToObj = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const toRecord = m => ({ san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to, fen: m.after, color: m.color });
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

// Convierte una línea UCI en SAN con números de jugada.
function pvToSan(fen, pv, max = 16) {
  const c = new Chess(fen);
  let num = +fen.split(' ')[5] || 1;
  const out = [];
  for (const u of pv.slice(0, max)) {
    let m;
    try { m = c.move(uciToObj(u)); } catch { break; }
    const prefix = m.color === 'w' ? `${num}.` : (out.length === 0 ? `${num}...` : '');
    out.push({ san: m.san, prefix });
    if (m.color === 'b') num++;
  }
  return out;
}

function moveLabel(fenBefore, san) {
  const [, turn, , , , full] = fenBefore.split(' ');
  return `${full}${turn === 'w' ? '.' : '...'} ${san}`;
}

function terminalScore(c) {
  if (c.isCheckmate()) return { mate: 0, win: c.turn() === 'w' ? 'b' : 'w' };
  if (c.isGameOver()) return { cp: 0 };
  return null;
}

// How a game ended, from the stored code (game.js END_REASONS); unknown old texts are shown as they are
const REASON_TEXT = {
  checkmate: 'Jaque mate', resigned: 'Te rendiste', stalemate: 'Tablas por rey ahogado',
  'insufficient-material': 'Tablas por material insuficiente', repetition: 'Tablas por triple repetición',
  'fifty-moves': 'Tablas por la regla de las 50 jugadas', timeout: 'Sin tiempo', agreement: 'Tablas de mutuo acuerdo', draw: 'Tablas',
};
const reasonText = code => REASON_TEXT[code] || code || '';

function gameOverText(c) {
  const code = endReason(c);
  return code === 'checkmate' ? `Jaque mate — ganan las ${c.turn() === 'w' ? 'negras' : 'blancas'}` : reasonText(code);
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const badge = cls => `<span class="badge" title="${CLASSES[cls].label}">${classIcon(cls)}</span>`;
const eloLabel = elo => (elo === 'max' ? 'máx' : elo);

// Short confirmations ("PGN copiado"). Errors never go here: they use showError (stays until closed).
function toast(text, ms = 2600) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  toast.ms = ms;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
}
$('toast').addEventListener('mouseenter', () => clearTimeout(toast.timer));
$('toast').addEventListener('mouseleave', () => { toast.timer = setTimeout(() => $('toast').classList.add('hidden'), 1500); });

// Errors and messages that need the user: a banner that stays until it is closed.
function showError(text) {
  $('bannerText').textContent = text;
  $('banner').classList.remove('hidden');
}
const hideError = () => $('banner').classList.add('hidden');
$('bannerClose').onclick = hideError;

// ---------------------------------------------------------------- Partida actual (derivados)
const mainMoves = () => replay(S.game); // { san, uci, from, to, color, fen }
const mainFen = ply => fenAt(S.game, ply);
const sideOf = color => S.game.sides[color];
const isBot = color => sideOf(color).type === 'bot';
const hasBot = () => isBot('w') || isBot('b');
const hasHuman = () => !isBot('w') || !isBot('b');
const atEnd = () => !S.variation && S.ply === S.game.moves.length;
const turnOf = fen => fen.split(' ')[1];

// Posición que se está viendo y la última jugada hecha para llegar a ella.
function current() {
  const v = S.variation;
  if (v) return { fen: v.moves[v.ply - 1].fen, last: v.moves[v.ply - 1] };
  return { fen: mainFen(S.ply), last: mainMoves()[S.ply - 1] };
}

// ---------------------------------------------------------------- Tablero
const cg = Chessground($('board'), {
  coordinates: true,
  animation: { enabled: true, duration: 170 },
  highlight: { lastMove: true, check: true },
  movable: { free: false, showDests: true, events: { after: onBoardMove } },
  premovable: { enabled: false },
  draggable: { showGhost: true },
  drawable: { enabled: true, visible: true },
  events: { change: onEditChange, select: onSquareSelect },
});

// ¿Puede mover el usuario en la posición que se ve? En una variante, siempre (es exploración);
// en la partida, solo si a ese bando lo llevas tú y no hay un bot pensando.
function canUserMove(fen) {
  if (S.variation) return true;
  if (S.bot.thinking) return false;
  return !isBot(turnOf(fen));
}

function updateBoard() {
  if (S.view === 'practice') return applyPracticeBoard();
  if (S.edit) return applyEditBoard();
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

// Ícono sobre la esquina superior derecha de la casilla (la casilla mide 100×100)
function badgeSvg(cls) {
  return classIcon(cls, { size: 42, x: 63, y: -5 });
}

function updateShapes() {
  // Arrows and badges belong to the game view: in Practice they would give away the solution
  if (S.view === 'practice') return cg.setAutoShapes(S.practice.cur?.shapes || []);
  if (S.edit) return cg.setAutoShapes([]);
  const shapes = [];
  const fen = current().fen;
  const liveHere = S.live.fen === fen;
  if (S.engineOn && liveHere) {
    S.live.lines.slice(0, 3).forEach((l, i) => {
      if (l?.pv?.[0]) shapes.push({ orig: l.pv[0].slice(0, 2), dest: l.pv[0].slice(2, 4), brush: i === 0 ? 'paleBlue' : 'paleGrey', modifiers: { lineWidth: i === 0 ? 12 : 7 } });
    });
  } else if (S.bot.hint && liveHere && S.live.lines[0]?.pv?.[0]) {
    const u = S.live.lines[0].pv[0];
    shapes.push({ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'green' });
  }
  // Revisión: símbolo de la jugada y flecha verde con lo que había que jugar
  const info = !S.variation && S.ply > 0 && S.analysis?.info[S.ply - 1];
  if (info) {
    const m = mainMoves()[S.ply - 1];
    shapes.push({ orig: m.to, customSvg: { html: badgeSvg(info.cls) } });
    if (['inaccuracy', 'mistake', 'miss', 'blunder'].includes(info.cls) && info.best) {
      shapes.push({ orig: info.best.slice(0, 2), dest: info.best.slice(2, 4), brush: 'green' });
    }
  }
  cg.setAutoShapes(shapes);
}

function pickPromotion(color) {
  return new Promise(resolve => {
    const el = $('promo');
    const col = colorName(color);
    el.innerHTML = `<div class="choices cg-wrap">${[['queen', 'q'], ['rook', 'r'], ['bishop', 'b'], ['knight', 'n']]
      .map(([role, p]) => `<piece class="${role} ${col}" data-p="${p}"></piece>`).join('')}</div>`;
    el.classList.remove('hidden');
    el.onclick = e => {
      el.classList.add('hidden');
      el.onclick = null;
      resolve(e.target.dataset?.p || null);
    };
  });
}

async function onBoardMove(orig, dest) {
  if (S.edit) return; // en el editor las piezas se mueven libremente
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
  if (practicing) return practiceMove(rec);
  userMove(rec);
}

// ---------------------------------------------------------------- Jugadas
// Jugada hecha en el tablero. En la partida: si coincide con la que seguía, avanza; si no, en tus
// partidas reemplaza la continuación y en las importadas abre una variante (no se tocan).
function userMove(rec) {
  if (S.variation) return exploreMove(rec);
  const next = S.game.moves[S.ply];
  if (next?.uci === rec.uci) { S.ply++; return refresh(); }
  if (!canOverwrite(S.game)) { S.variation = { basePly: S.ply, moves: [rec], ply: 1 }; return refresh(); }
  stopReview();
  S.game = addMove(S.game, rec.uci, { atPly: S.ply });
  S.ply++;
  S.bot.hint = false;
  S.bot.token++; // una jugada pendiente de un bot ya no corresponde
  afterGameChange();
}

// Jugada dentro de una variante (o que abre una): nunca modifica la partida guardada.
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

// Juega una línea del motor desde la posición actual, siempre como variante.
function playLine(ucis) {
  for (const u of ucis) {
    const rec = applyMove(current().fen, u);
    if (!rec) break;
    exploreMove(rec);
  }
  refresh();
}

function navigate(to) {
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
  S.bot.hint = false;
  refresh();
  maybeBotMove();
}

function gotoPly(ply) {
  S.variation = null;
  S.ply = Math.max(0, Math.min(S.game.moves.length, ply));
  refresh();
}

// Tras cualquier cambio de la partida: fin de partida, guardado, redibujar y turno del bot.
function afterGameChange() {
  const fen = mainFen(S.game.moves.length);
  const c = new Chess(fen);
  if (c.isGameOver() && !S.game.result) {
    const result = c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
    S.game = setResult(S.game, result, endReason(c));
  }
  recomputeAnalysis();
  scheduleSave();
  refresh();
  maybeBotMove();
}

// ---------------------------------------------------------------- Bots
// Un bot juega cuando le toca en la última posición de la partida (no en variantes ni en pausa).
function maybeBotMove() {
  if (S.view !== 'game' || S.edit || S.bot.thinking || S.bot.paused || S.variation || S.game.result) return;
  const n = S.game.moves.length;
  const fen = mainFen(n);
  const color = turnOf(fen);
  if (!isBot(color) || new Chess(fen).isGameOver()) return;
  botMove(color, fen, n);
}

async function botMove(color, fen, n) {
  const token = ++S.bot.token;
  const gameId = S.game.id;
  const bot = sideOf(color).bot;
  S.bot.thinking = true;
  refresh();
  const t0 = performance.now();
  let uci;
  try {
    uci = await engine.botMove(fen, bot.elo);
  } catch (err) {
    showError(`El bot no pudo elegir jugada (${err.message}). Pulsa ⏸ y ▶ o vuelve a abrir la partida.`);
  }
  // Pausa mínima para que se vea natural (más larga entre dos bots, para poder seguir la partida)
  const wait = (hasHuman() ? 450 : 900) - (performance.now() - t0);
  if (wait > 0) await sleep(wait);
  if (token !== S.bot.token || S.game.id !== gameId) return; // la partida cambió mientras pensaba
  S.bot.thinking = false;
  if (!uci || S.game.moves.length !== n) return refresh();
  const followed = S.ply === n && !S.variation; // si estabas viendo el final, sigues viéndolo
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
  // Contra un bot: deshace hasta que vuelva a ser tu turno. Si no, una jugada.
  let g = undoMoves(S.game, 1);
  if (hasBot() && hasHuman()) while (g.moves.length && isBot(turnOf(fenAt(g, g.moves.length)))) g = undoMoves(g, 1);
  S.game = g;
  S.variation = null;
  S.ply = S.game.moves.length;
  afterGameChange();
}

function resign() {
  const human = ['w', 'b'].find(c => !isBot(c));
  if (!human || !hasBot() || S.game.result) return;
  S.bot.token++;
  S.bot.thinking = false;
  S.game = setResult(S.game, human === 'w' ? '0-1' : '1-0', 'resigned');
  afterGameChange();
}

// Cambia quién lleva un lado (también a mitad de partida); queda registrado en la misma partida.
function changeSide(color, value) {
  const side = sideFromValue(value);
  S.bot.token++;
  S.bot.thinking = false;
  S.game = setSide(S.game, color, side);
  if (side.type === 'bot' && hasHuman()) S.engineOn = $('engineToggle').checked = false;
  afterGameChange();
}

// ---------------------------------------------------------------- Selectores de lado
function sideOptions(selected, extra = null) {
  const opts = [['human', 'Tú'], ...BOTS.map((b, i) => [`bot:${i}`, `${b.avatar} ${b.name} (${eloLabel(b.elo)})`])];
  if (extra) opts.push(extra);
  return opts.map(([v, label]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${esc(label)}</option>`).join('');
}

function sideFromValue(value) {
  if (value === 'human') return HUMAN;
  if (value === 'custom') return botSide(customBot(S.setup.customElo));
  if (value.startsWith('elo:')) return botSide(customBot(+value.slice(4)));
  return botSide(BOTS[+value.split(':')[1]]);
}

// Valor del selector para el lado actual de la partida (un bot personalizado se agrega como opción)
function sideValue(side) {
  if (side.type === 'human') return { value: 'human' };
  const i = BOTS.findIndex(b => b.name === side.bot.name && b.elo === side.bot.elo);
  if (i >= 0) return { value: `bot:${i}` };
  const value = `elo:${side.bot.elo}`;
  return { value, extra: [value, `⚙️ ${side.bot.name} (${eloLabel(side.bot.elo)})`] };
}

const SITE_NAME = site => (/chess\.com/i.test(site || '') ? 'chess.com' : /lichess/i.test(site || '') ? 'Lichess' : null);

function renderPlayers() {
  const imported = !canOverwrite(S.game);
  $('importedInfo').classList.toggle('hidden', !imported);
  document.querySelector('.players-card').classList.toggle('imported', imported);
  if (imported) {
    const h = S.game.headers, site = SITE_NAME(h.Site);
    const who = c => `<b>${esc(sideName(S.game, c))}</b>${h[c === 'w' ? 'WhiteElo' : 'BlackElo'] ? ` (${esc(h[c === 'w' ? 'WhiteElo' : 'BlackElo'])})` : ''}`;
    $('importedInfo').innerHTML = `Partida importada${site ? ` de ${site}` : ''} · ${who('w')} con blancas contra ${who('b')} con negras`;
  }
  for (const color of ['w', 'b']) {
    const { value, extra } = sideValue(sideOf(color));
    const sel = $(color === 'w' ? 'sideW' : 'sideB');
    sel.innerHTML = sideOptions(value, extra);
    sel.disabled = !canOverwrite(S.game); // en partidas importadas los lados son las personas reales
  }
  const st = $('playStatus');
  const c = new Chess(mainFen(S.game.moves.length));
  const turn = c.turn();
  const r = S.game.result;
  st.classList.toggle('thinking', S.bot.thinking);
  st.textContent = r ? `${r.reason ? `${reasonText(r.reason)} · ` : ''}${r.result === '1/2-1/2' ? 'Tablas' : r.result === '1-0' ? 'Ganan las blancas' : 'Ganan las negras'}`
    : S.bot.thinking ? `${sideOf(turn).bot.name} está pensando`
    : S.variation ? 'Explorando una variante — "Volver a la partida" para seguir'
    : !atEnd() ? 'Viendo una jugada anterior — ve al final (⏭) para seguir'
    : S.bot.paused && hasBot() ? 'Bots en pausa'
    : `Turno de las ${turn === 'w' ? 'blancas' : 'negras'}${isBot(turn) ? '' : hasBot() ? ' (tú)' : ''}`;

  const own = canOverwrite(S.game);
  const humanVsBot = hasBot() && hasHuman();
  $('btnHint').hidden = !humanVsBot;
  $('btnHint').disabled = !!r || S.bot.thinking || !atEnd() || isBot(turn);
  $('btnUndo').hidden = !own;
  $('btnUndo').disabled = !S.game.moves.length;
  $('btnResign').hidden = !humanVsBot;
  $('btnResign').disabled = !!r;
  $('btnPause').hidden = !(isBot('w') && isBot('b'));
  $('btnPause').textContent = S.bot.paused ? '▶ Seguir' : '⏸ Pausar';
}

// ---------------------------------------------------------------- Análisis en vivo
let liveTimer, renderQueued = false;

function wantLive() {
  return (S.engineOn || S.bot.hint) && !S.review?.running && !S.batch && S.view === 'game';
}

// Detener el motor, salvo que esté analizando partidas del historial (eso se detiene aparte)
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
  });
}

const fmtNps = n => (!n ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M nodos/s` : `${Math.round(n / 1e3)} k nodos/s`);

function renderLive() {
  const box = $('pvLines'), meta = $('engineMeta');
  const fen = current().fen;
  const c = new Chess(fen);
  if (!S.engineOn) {
    box.innerHTML = `<div class="pv-empty">Motor apagado${hasBot() && hasHuman() ? ' (para no ver la solución mientras juegas)' : ''}</div>`;
    meta.textContent = 'apagado';
    return;
  }
  if (S.review?.running) { box.innerHTML = '<div class="pv-empty">Analizando la partida…</div>'; meta.textContent = 'análisis en curso'; return; }
  if (S.batch) { box.innerHTML = '<div class="pv-empty">El motor está analizando tus partidas del historial. Para usarlo aquí, espera a que termine o pulsa "Detener" abajo.</div>'; meta.textContent = 'en pausa'; return; }
  if (c.isGameOver()) { box.innerHTML = `<div class="pv-empty">${gameOverText(c)}</div>`; meta.textContent = 'fin de la partida'; return; }
  const L = S.live;
  const lines = L.fen === fen ? L.lines.filter(Boolean) : [];
  const top = lines[0];
  meta.textContent = top ? `Prof. ${top.depth}${L.done ? '' : '…'} · ${fmtNps(top.nps)}` : 'calculando…';
  box.innerHTML = lines.length
    ? lines.map((l, i) => {
      const san = pvToSan(fen, l.pv);
      const neg = l.score.mate != null ? l.score.win === 'b' : l.score.cp < 0;
      return `<div class="pv-line"><span class="pv-eval ${neg ? 'neg' : ''}">${formatScore(l.score)}</span>` +
        `<span class="pv-moves">${san.map((m, j) => `${m.prefix ? `<span class="num">${m.prefix}</span>` : ''}<span class="mv" data-line="${i}" data-idx="${j}">${m.san}</span>`).join(' ')}</span></div>`;
    }).join('')
    : '<div class="pv-empty">Calculando…</div>';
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
  const sc = currentEval();
  bar.classList.toggle('invisible', !S.engineOn && !sc);
  bar.classList.toggle('flipped', S.orientation === 'black');
  const w = sc ? winPct(sc) : 50;
  $('evalFill').style.height = `${w}%`;
  label.textContent = sc ? formatEval(sc, 1).replace(/^[+\u2212]/, '') : '';
  // La etiqueta va del lado del bando que lleva ventaja
  const whiteAhead = w >= 50;
  const atBottom = whiteAhead === (S.orientation === 'white');
  label.style.top = atBottom ? 'auto' : '4px';
  label.style.bottom = atBottom ? '4px' : 'auto';
  label.style.color = whiteAhead ? '#222' : '#eee';
}

// ---------------------------------------------------------------- Análisis de la partida (incremental)
// Solo se mandan al motor las posiciones que todavía no están analizadas a esa profundidad; el
// resultado se guarda dentro de la partida, así analizar de nuevo después de seguir jugando solo
// procesa lo nuevo y el historial conserva una sola partida.
function startReview() {
  const depth = +$('reviewDepth').value;
  if (!S.game.moves.length) return toast('No hay jugadas para analizar');
  if (S.batch) return toast('El motor está analizando tus partidas del historial. Espera a que termine o pulsa "Detener" abajo.', 5000);
  const pending = pendingAnalysis(S.game, depth);
  if (!pending.length) return toast('Ya está todo analizado');
  stopReview();
  const review = { depth, total: pending.length, done: 0, running: true };
  S.review = review;
  S.live = {};
  clearTimeout(liveTimer);
  let lastPaint = 0;
  engine.review(pending.map(p => p.fen), depth, r => {
    if (S.review !== review) return;
    S.game = recordAnalysis(S.game, [{ fen: pending[r.index].fen, result: r }], depth);
    review.done++;
    renderProgress();
    // Los resultados llegan desordenados; se reclasifica la partida completa cada cierto tiempo
    if (performance.now() - lastPaint > 300) { lastPaint = performance.now(); recomputeAnalysis(); renderMoveList(); renderGraph(); }
  }, () => {
    if (S.review !== review) return;
    review.running = false;
    S.review = null;
    recomputeAnalysis();
    scheduleSave();
    toast('Análisis terminado');
    refresh();
  });
  refresh();
}

function stopReview() {
  if (S.review?.running) {
    S.review.running = false;
    S.review = null;
    stopEngine();
    scheduleSave(); // lo analizado hasta aquí queda guardado
  }
}

// Elo de cada lado para ajustar la precisión: el de la partida importada o el del bot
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

// Clasifica todas las jugadas con lo analizado (Libro, Omisión, Genial… dependen de las vecinas)
function recomputeAnalysis() {
  S.results = analysisResults(S.game);
  S.analysis = S.results.some(Boolean)
    ? analyzeGame({ startFen: S.game.startFen, moves: mainMoves(), ratings: ratings() }, S.results, openingBook)
    : null;
}

function renderProgress() {
  const el = $('reviewProgress'), R = S.review;
  if (!R?.running) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.querySelector('.bar').style.width = `${(R.done / R.total) * 100}%`;
  el.querySelector('span').textContent = `Analizando posición ${R.done} de ${R.total} (prof. ${R.depth})`;
}

function renderReviewButton() {
  const btn = $('btnReview');
  const depth = +$('reviewDepth').value;
  const pending = S.game.moves.length ? pendingAnalysis(S.game, depth).length : 0;
  const analyzedSome = S.results?.some(Boolean);
  btn.disabled = !S.game.moves.length || !!S.review?.running || !!S.batch;
  btn.textContent = !pending && S.game.moves.length ? '✓ Analizada'
    : analyzedSome ? `★ Analizar lo nuevo (${pending})`
    : '★ Analizar';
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
      const t = timing.times[i];
      if (!t) return;
      const s = st[m.color];
      if (t.spent != null) s.spent.push(t.spent);
      if (t.pressure) {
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
  // El resumen (precisión y conteos) solo tiene sentido con toda la partida analizada
  if (!S.analysis || !isFullyAnalyzed(S.game) || S.review?.running) return card.classList.add('hidden');
  const st = computeStats();
  card.classList.remove('hidden');
  const opening = S.analysis.opening;
  card.innerHTML = `
    ${opening ? `<div class="opening">${badge('book')} ${esc(opening)}</div>` : ''}
    <div class="summary-players">
      <div class="who">${esc(sideName(S.game, 'w'))}</div><div></div><div class="who">${esc(sideName(S.game, 'b'))}</div>
      <div class="acc-box white">${st.w.accuracy != null ? formatNumber(st.w.accuracy) : '–'}</div><div class="label">Precisión</div><div class="acc-box black">${st.b.accuracy != null ? formatNumber(st.b.accuracy) : '–'}</div>
    </div>
    <table class="summary-table">${CLASS_ORDER.map(cls => `
      <tr><td class="count">${st.w.counts[cls] || 0}</td>
      <td class="name">${badge(cls)} ${CLASSES[cls].label}</td>
      <td class="count">${st.b.counts[cls] || 0}</td></tr>`).join('')}
    ${st.timed ? `
      <tr class="time-row first"><td class="count">${formatSpent(st.w.avg)}</td><td class="name">⏱ Tiempo medio por jugada</td><td class="count">${formatSpent(st.b.avg)}</td></tr>
      <tr class="time-row"><td class="count">${st.w.pressured}</td><td class="name">⏱ Jugadas con poco tiempo</td><td class="count">${st.b.pressured}</td></tr>
      <tr class="time-row"><td class="count ${st.w.pressuredErrors ? 'bad' : ''}">${st.w.pressuredErrors}</td><td class="name">⏱ Errores con poco tiempo</td><td class="count ${st.b.pressuredErrors ? 'bad' : ''}">${st.b.pressuredErrors}</td></tr>` : ''}
    </table>`;
}

function renderComment() {
  const card = $('commentCard');
  const i = S.ply - 1;
  const inf = !S.variation && i >= 0 && S.analysis?.info[i];
  if (!inf) return card.classList.add('hidden');
  const m = mainMoves()[i], fenBefore = mainFen(i);
  const verb = CLASSES[inf.cls].verb;
  const before = S.results[i]?.score, after = S.results[i + 1]?.score;
  let html = `<div class="title">${badge(inf.cls)} <span>${moveLabel(fenBefore, m.san)} ${verb}</span>
    <span class="evals">${formatScore(before)} → ${formatScore(after)}</span></div>`;
  // Con la partida ya decidida, perder algo de ventaja casi no cambia las probabilidades: por eso
  // una jugada floja puede salir "Excelente" o "Bien". Se explica para que no confunda.
  const moverCp = s => (s?.mate != null ? (s.win === m.color ? 10000 : -10000) : (m.color === 'w' ? s?.cp : -s?.cp));
  const cpBefore = moverCp(before), cpAfter = moverCp(after);
  if (['excellent', 'good'].includes(inf.cls) && Math.abs(cpBefore) >= 500 && cpBefore - cpAfter >= 50) {
    const lost = cpAfter <= -9000 ? 'permitir un mate' : `perder ${formatNumber((cpBefore - cpAfter) / 100)} peones`;
    html += `<div class="line">${cpBefore > 0 ? 'Ya ibas ganando' : 'La posición ya estaba perdida'} (${formatScore(before)}), así que ${lost} casi no cambia el resultado.</div>`;
  }
  // Por qué: causas concretas sacadas de las líneas del motor (pieza sin defensa, mate, material…)
  const why = explainMove({ fenBefore, uci: m.uci, color: m.color, cls: inf.cls, before: S.results[i], after: S.results[i + 1] });
  if (why.good) html += `<div class="why good"><b>${esc(m.san)}</b> ${esc(why.good)}.</div>`;
  if (why.bad) html += `<div class="why bad">${esc(why.bad)}</div>`;
  if (inf.best && inf.best !== m.uci && inf.cls !== 'book') {
    const line = pvToSan(fenBefore, inf.bestPv || [inf.best], 10);
    const bestSan = line[0]?.san ?? inf.best;
    html += why.better
      ? `<div class="why better">La mejor era <b>${esc(bestSan)}</b>: ${esc(why.better)}.</div>
        <div class="line"><button class="ghost small" id="btnShowLine">Ver línea ▶</button></div>`
      : `<div class="detail">La mejor era <b>${esc(bestSan)}</b></div>
        <div class="line">${line.map(x => `${x.prefix} ${x.san}`).join(' ')}
        <button class="ghost small" id="btnShowLine">Ver línea ▶</button></div>`;
  }
  const t = gameTimes()?.times[i];
  if (t?.spent != null) {
    html += t.pressure
      ? `<div class="clock-note ${t.pressure}">⏱ Jugada con ${PRESSURE_TEXT[t.pressure]}: la pensó con ${formatClock(t.before)} en el reloj (usó ${formatSpent(t.spent)}).</div>`
      : `<div class="clock-note">⏱ Usó ${formatSpent(t.spent)} · le quedaban ${formatClock(t.clock)}</div>`;
  }
  card.innerHTML = html;
  card.classList.remove('hidden');
  $('btnShowLine')?.addEventListener('click', () => {
    S.ply = i;
    playLine((inf.bestPv || [inf.best]).slice(0, 10));
  });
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
  const area = pts.length ? `<path d="M0,${H} L${pts.join(' L')} L${lastX},${H} Z" fill="#ebe8e4"/>` : '';
  let marks = '';
  S.analysis?.info.forEach((inf, i) => {
    if (inf && ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(inf.cls)) {
      marks += `<circle cx="${x(i + 1)}" cy="${y(i + 1)}" r="3.5" fill="${CLASSES[inf.cls].color}" stroke="#1a1917" stroke-width="1"/>`;
    }
  });
  const cur = S.variation ? S.variation.basePly : S.ply;
  svg.innerHTML = `
    <rect width="${W}" height="${H}" fill="#3a3733"/>
    ${area}
    <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#8a857e" stroke-dasharray="3 3" stroke-width="1"/>
    <line x1="${x(cur)}" y1="0" x2="${x(cur)}" y2="${H}" stroke="#7fb04c" stroke-width="2"/>
    ${marks}`;
}

// ---------------------------------------------------------------- Relojes
// Tiempos de la partida abierta: { tc, times, first } o null si no tiene reloj.
const timesCache = new WeakMap();
function gameTimes() {
  const g = S.game;
  if (timesCache.has(g.moves)) return timesCache.get(g.moves);
  const clocks = gameClocks(g);
  const tc = parseTimeControl(g.headers.TimeControl);
  const first = turnOf(g.startFen);
  const t = clocks.length && !tc?.daily ? { tc, times: moveTimes(clocks, tc, first), first } : null;
  timesCache.set(g.moves, t);
  return t;
}

const PRESSURE_TEXT = { low: 'poco tiempo', critical: 'apuro de tiempo' };

// ---------------------------------------------------------------- Lista de jugadas
function moveRows(moves, startFen, activeIdx, cellAttrs, timing = null) {
  if (!moves.length) return '';
  let num = +startFen.split(' ')[5] || 1;
  let html = '';
  // Columna de tiempo usado: una barra por jugada, proporcional a la que más tardó
  const max = timing ? Math.max(1, ...timing.times.map(t => t?.spent || 0)) : 0;
  const bar = (i, color) => {
    const t = timing.times[i];
    if (!t || t.spent == null) return `<div class="t ${color}"></div>`;
    const tip = `Usó ${formatSpent(t.spent)}; le quedaban ${formatClock(t.clock)}${t.pressure ? ` (${PRESSURE_TEXT[t.pressure]})` : ''}`;
    return `<div class="t ${color} ${t.pressure || ''}" title="${tip}"><span class="bar" style="width:${Math.max(3, (t.spent / max) * 100).toFixed(0)}%"></span><span class="sec">${formatSpent(t.spent)}</span></div>`;
  };
  let rowStart = 0;
  moves.forEach((m, i) => {
    if (m.color === 'w') { html += `<div class="num">${num}.</div>`; rowStart = i; }
    else if (i === 0) { html += `<div class="num">${num}.</div><div class="move">…</div>`; rowStart = -1; }
    const inf = S.analysis?.info[i];
    const showBadge = inf && ['brilliant', 'great', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(inf.cls);
    html += `<div class="move ${i === activeIdx ? 'active' : ''}" ${cellAttrs(i)}><span>${m.san}</span>${showBadge ? badge(inf.cls) : ''}</div>`;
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
    el.innerHTML = '<div class="empty">Mueve las piezas en el tablero, empieza una partida nueva o importa una para analizarla.</div>';
    return;
  }
  const active = S.variation ? -1 : S.ply - 1;
  el.innerHTML = moveRows(mainMoves(), g.startFen, active, i => `data-ply="${i + 1}"`, timing) +
    (g.result ? `<div class="result-row">${g.result.result}</div>` : '');
  scrollActive(el);
}

function renderVariation() {
  const el = $('variation'), v = S.variation;
  if (!v) return el.classList.add('hidden');
  el.classList.remove('hidden');
  let num = +mainFen(v.basePly).split(' ')[5];
  el.innerHTML = '<span class="label">Variante:</span>' + v.moves.map((m, i) => {
    const prefix = m.color === 'w' ? `${num}. ` : (i === 0 ? `${num}... ` : '');
    if (m.color === 'b') num++;
    return `<span class="num">${prefix}</span><span class="mv ${i === v.ply - 1 ? 'active' : ''}" data-vply="${i + 1}">${m.san}</span>`;
  }).join(' ') + '<button class="ghost small" id="btnExitVar">✕ Volver a la partida</button>';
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
    return `<span class="clock ${level} ${color === toMove ? 'running' : ''}" title="Reloj en esta posición">${formatClock(sec)}</span>`;
  };
  const tag = color => {
    const side = sideOf(color);
    const name = side.type === 'bot' ? `${side.bot.avatar || ''} ${side.bot.name}` : sideName(S.game, color);
    const rating = Number.isFinite(r[color]) ? (side.type === 'bot' && side.bot.elo === 'max' ? 'máx' : r[color]) : null;
    const acc = st?.[color].accuracy;
    return `<span class="swatch ${colorName(color)}"></span>${esc(name)}${rating ? ` <span class="rating">(${esc(rating)})</span>` : ''}<span class="tag-right">${acc != null ? `<span class="acc">Precisión ${formatNumber(acc)}</span>` : ''}${clock(color)}</span>`;
  };
  const [top, bottom] = S.orientation === 'white' ? ['b', 'w'] : ['w', 'b'];
  $('tagTop').innerHTML = tag(top);
  $('tagBottom').innerHTML = tag(bottom);
}

// ---------------------------------------------------------------- Abrir y crear partidas
// Pone una partida en pantalla. ply: posición inicial a mostrar (por defecto, el final).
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
  const humans = ['w', 'b'].filter(c => !isBot(c));
  S.orientation = orientation || (game.mine ? colorName(game.mine) : humans.length === 1 ? colorName(humans[0]) : S.orientation);
  // Jugando contra un bot, el motor arranca apagado para no ver la solución
  S.engineOn = $('engineToggle').checked = !(hasBot() && hasHuman());
  // Si ya se analizó, el selector toma esa profundidad (si no, "analizar lo nuevo" pediría todo otra vez)
  const depths = Object.values(game.analysis.positions).map(p => p.depth);
  const select = $('reviewDepth');
  if (depths.length && [...select.options].some(o => +o.value === Math.max(...depths))) select.value = String(Math.max(...depths));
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

// PGN o FEN → Partida importada. Si ya estaba en el historial (mismo enlace), abre esa.
async function importPgn(pgn, { orientation = null } = {}) {
  let game = gameFromPgn(pgn);
  if (orientation) game = { ...game, mine: orientation === 'black' ? 'b' : 'w' };
  const key = importKey(game);
  // (las guardadas antes de la clave solo tienen el enlace, que es la clave cuando lo hay)
  const existing = (await fetchHistory()).find(e => e.key === key || (e.link && e.link === key));
  if (existing) {
    await openSaved(existing.id, { orientation });
    toast('Esa partida ya estaba en tu historial');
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

// ---------------------------------------------------------------- Guardado automático e historial
let saveTimer = null;

// Se guarda solo lo que vale la pena: partidas con jugadas, importadas o desde una posición propia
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
    if (!r.ok) throw new Error((await r.json()).error || r.status);
    if (S.history.open) refreshHistory();
  } catch (err) {
    showError(`No se pudo guardar la partida (${err.message}). Lo que hiciste sigue en pantalla; vuelve a intentarlo más tarde.`);
  }
}

async function fetchHistory() {
  try {
    const r = await fetch('/api/games');
    S.history.list = r.ok ? await r.json() : [];
  } catch {
    S.history.list = [];
  }
  return S.history.list;
}

async function refreshHistory() {
  await fetchHistory();
  renderHistory();
}

async function openSaved(id, { orientation = null } = {}) {
  try {
    const r = await fetch(`/api/games/${id}`);
    if (!r.ok) throw new Error('no se encontró');
    const game = parseGame(await r.json());
    setGame(game, { ply: game.source === 'import' ? 0 : game.moves.length, orientation });
    toggleHistory(false);
  } catch (err) {
    showError(`No se pudo abrir la partida (${err.message}).`);
  }
}

async function deleteSaved(id) {
  const entry = S.history.list.find(e => e.id === id);
  if (!confirm(`¿Borrar "${entry?.title || 'esta partida'}" del historial?`)) return;
  await fetch(`/api/games/${id}`, { method: 'DELETE' });
  if (id === S.game.id) S.game = { ...S.game, id: createGame().id }; // la que está abierta queda como nueva
  refreshHistory();
}

// Cambia el nombre de la partida abierta (vacío = nombre automático)
function renameCurrent(text) {
  const title = text.trim() === defaultTitle(S.game) ? '' : text;
  if ((S.game.title || '') === title.trim()) return;
  S.game = setTitle(S.game, title);
  renderMoveList();
  saveNow();
}

// Cambia el nombre de una partida del historial sin abrirla
async function renameSaved(id, text) {
  if (id === S.game.id) return renameCurrent(text);
  try {
    const r = await fetch(`/api/games/${id}`);
    if (!r.ok) throw new Error('no se encontró');
    const data = await r.json();
    const game = setTitle(parseGame(data), text.trim() === defaultTitle(parseGame(data)) ? '' : text);
    const record = withSummary(game, { accuracy: data.summary?.accuracy, opening: data.summary?.opening });
    const w = await fetch(`/api/games/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record) });
    if (!w.ok) throw new Error(w.status);
  } catch (err) {
    showError(`No se pudo cambiar el nombre (${err.message}).`);
  }
  refreshHistory();
}

// Convierte el título de una entrada del historial en un campo de texto
function startHistoryRename(item) {
  const el = item.querySelector('.h-title');
  if (!el || el.querySelector('input')) return;
  const entry = S.history.list.find(e => e.id === item.dataset.id);
  el.innerHTML = '<input class="h-rename" maxlength="120" spellcheck="false">';
  const input = el.querySelector('input');
  input.value = entry?.title || '';
  input.focus();
  input.select();
  let done = false;
  const finish = save => {
    if (done) return;
    done = true;
    if (save && input.value.trim() && input.value !== entry?.title) renameSaved(item.dataset.id, input.value);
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

const SOURCE_LABEL = { bot: 'Contra bot', manual: 'Sin bots', custom: 'Tablero armado', import: 'Importada' };

function renderHistory() {
  if (!S.history.open) return;
  const q = S.history.filter.trim().toLowerCase();
  const items = S.history.list.filter(e => !q || [e.title, e.white, e.black, e.opening].some(t => t?.toLowerCase().includes(q)));
  const date = t => new Date(t).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
  const day = d => new Date(`${d}T12:00`).toLocaleDateString('es', { dateStyle: 'medium' });
  const missing = S.history.list.filter(needsAnalysis).length;
  $('btnAnalyzeMissing').classList.toggle('hidden', !missing || !!S.batch);
  $('btnAnalyzeMissing').textContent = `★ Analizar las que faltan (${missing})`;
  $('historyList').innerHTML = items.length ? items.map(e => `
    <div class="history-item ${e.id === S.game.id ? 'current' : ''}" data-id="${esc(e.id)}">
      <div class="h-title"><button class="h-open" title="Abrir: ${esc(e.title)}">${esc(e.title)}</button></div>
      <div class="h-actions">
        <button class="ghost" data-act="rename" title="Cambiar el nombre" aria-label="Cambiar el nombre de ${esc(e.title)}">✎</button>
        <button class="ghost" data-act="delete" title="Borrar" aria-label="Borrar ${esc(e.title)}">🗑</button>
      </div>
      <div class="h-meta">
        <span>${SOURCE_LABEL[e.source] || ''}</span>
        <span>${e.moves ?? 0} ${e.moves === 1 ? 'jugada' : 'jugadas'}</span>
        ${e.result ? `<span>${esc(e.result)}</span>` : ''}
        ${e.accuracy ? `<span class="h-acc">Precisión ${e.accuracy.w} / ${e.accuracy.b}</span>` : needsAnalysis(e) ? '<span class="h-pending">Sin analizar</span>' : ''}
        <span>${e.played ? `Jugada el ${day(e.played)}` : date(e.updatedAt)}</span>
      </div>
    </div>`).join('')
    : `<div class="history-empty">${q ? 'Ninguna partida coincide.' : 'Todavía no hay partidas guardadas. Se guardan solas al jugar, importar o analizar.'}</div>`;
}

function toggleHistory(open = !S.history.open) {
  const wasOpen = S.history.open;
  S.history.open = open;
  $('historyPanel').inert = !open;
  if (wasOpen && !open && $('historyPanel').contains(document.activeElement)) $('btnHistory').focus();
  $('historyPanel').classList.toggle('open', open);
  $('historyPanel').setAttribute('aria-hidden', String(!open));
  $('historyBackdrop').classList.toggle('hidden', !open);
  if (open) { renderHistory(); refreshHistory(); $('historySearch').focus(); }
}

// ---------------------------------------------------------------- Panel "Nueva partida"
function renderNewGame() {
  const custom = S.setup.customElo;
  const extra = ['custom', `⚙️ Bot de Elo exacto (${custom})`];
  $('newSideW').innerHTML = sideOptions(S.setup.w, extra);
  $('newSideB').innerHTML = sideOptions(S.setup.b, extra);
  $('eloCustom').classList.toggle('hidden', S.setup.w !== 'custom' && S.setup.b !== 'custom');
  const describe = (value, label) => {
    if (value === 'human') return `<b>${label}:</b> tú.`;
    const bot = value === 'custom' ? customBot(custom) : BOTS[+value.split(':')[1]];
    return `<b>${label}:</b> ${bot.avatar} ${bot.name} (${eloLabel(bot.elo)}) — ${bot.desc}`;
  };
  $('newBotInfo').innerHTML = `${describe(S.setup.w, 'Blancas')}<br>${describe(S.setup.b, 'Negras')}`;
  renderEditor();
}

// ---------------------------------------------------------------- Armar el tablero
// En la pestaña "Nueva partida" el tablero se puede editar: poner piezas con un clic (pincel),
// arrastrarlas desde la paleta, moverlas o quitarlas. Lo armado se recuerda al cambiar de pestaña.
const ROLES = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
const ROLE_NAMES = { king: 'rey', queen: 'dama', rook: 'torre', bishop: 'alfil', knight: 'caballo', pawn: 'peón' };
const FEMININE = new Set(['queen', 'rook']);
// "dama negra", "caballo blanco"
const pieceName = (role, color) => `${ROLE_NAMES[role]} ${color === 'white' ? 'blanc' : 'negr'}${FEMININE.has(role) ? 'a' : 'o'}`;
const KINGS_ONLY = '4k3/8/8/8/8/8/8/4K3';

// Enroques que el usuario desmarcó entre los que la posición permite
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
  S.bot.token++; // un bot de la partida abierta no mueve mientras armas el tablero
  S.bot.thinking = false;
  stopEngine();
  for (const [id, color] of [['paletteW', 'white'], ['paletteB', 'black']]) {
    $(id).innerHTML = ROLES.map(role => `<piece class="${role} ${color}" data-role="${role}" data-color="${color}" title="${pieceName(role, color)}: clic para elegir, o arrastra al tablero"></piece>`).join('');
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

// Clic en una casilla con el pincel o la goma
function onSquareSelect(key) {
  const brush = S.edit?.brush;
  if (!brush) return;
  if (brush === 'eraser') cg.setPieces(new Map([[key, undefined]]));
  else {
    // Volver a hacer clic con la misma pieza la quita (para corregir rápido)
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
  document.querySelectorAll('.palette piece').forEach(p =>
    p.classList.toggle('selected', !!brush?.role && p.dataset.role === brush.role && p.dataset.color === brush.color));
  $('btnEraser').classList.toggle('active', brush === 'eraser');
  $('btnHand').classList.toggle('active', brush == null);
  $('brushHint').innerHTML = brush === 'eraser' ? 'Goma: haz clic en las piezas que quieras quitar.'
    : brush ? `Haz clic en las casillas para poner <b>${pieceName(brush.role, brush.color)}</b>. Clic de nuevo sobre una la quita.`
      : 'Mover: arrastra las piezas del tablero. Elige una pieza de arriba para ponerla con clics.';

  const possible = possibleCastling(S.edit.board);
  const labels = { K: 'Blancas O-O', Q: 'Blancas O-O-O', k: 'Negras O-O', q: 'Negras O-O-O' };
  $('editCastling').innerHTML = '<span>Enroques</span>' + [...'KQkq'].map(r => {
    const ok = possible.includes(r);
    return `<label title="${ok ? '' : 'El rey o la torre no están en su casilla inicial'}"><input type="checkbox" data-right="${r}" ${ok ? '' : 'disabled'} ${ok && !S.edit.off.has(r) ? 'checked' : ''}> ${labels[r]}</label>`;
  }).join('');
  $('editTurn').value = S.edit.turn;

  const budget = pieceBudget(S.edit.board);
  // Only worth showing once a side has pieces beyond a normal game's set
  $('pieceBudget').innerHTML = [['w', 'Blancas'], ['b', 'Negras']].map(([c, name]) => {
    const { used, pawns } = budget[c];
    if (used - pawns <= 0) return '';
    const left = MAX_EXTRA - used;
    const tip = 'Stockfish acepta hasta 8 piezas además de las de una partida normal (1 dama, 2 torres, 2 alfiles y 2 caballos); cada peón que quede en el tablero cuenta como una.';
    return left >= 0
      ? `<span title="${tip}">${name}: puedes añadir ${left} ${left === 1 ? 'pieza más' : 'piezas más'}</span>`
      : `<span class="over" title="${tip}">${name}: sobran ${-left} ${left === -1 ? 'pieza' : 'piezas'}</span>`;
  }).join('');

  const fen = editFen();
  if (document.activeElement !== $('editFen')) $('editFen').value = fen;
  const problems = positionProblems(fen);
  $('editProblems').classList.toggle('ok', !problems.length);
  $('editProblems').innerHTML = problems.length ? problems.map(esc).join('<br>') : '✓ La posición se puede jugar.';
  $('btnStart').disabled = problems.length > 0;
}

// ---------------------------------------------------------------- Render general
function refresh() {
  updateBoard();
  renderTags();
  renderPlayers();
  renderMoveList();
  renderVariation();
  renderComment();
  renderGraph();
  renderSummary();
  renderProgress();
  renderReviewButton();
  scheduleLive();
  renderLive();
  renderEvalBar();
}

function switchView(view) {
  const wasEditing = !!S.edit, wasPracticing = S.view === 'practice';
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
  if (view === 'game') maybeBotMove(); // retoma el bot si quedó esperando mientras armabas el tablero
  scheduleLive();
}

// ---------------------------------------------------------------- Diálogo de importación
const importState = { src: 'chesscom' };

function storageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } }

// ---------------------------------------------------------------- Practicar: ejercicios con tus errores
// Salen de las partidas analizadas del historial (ver practica.js). Se resuelven moviendo en el
// tablero: la jugada de Stockfish vale siempre; otra jugada la comprueba el motor, y si es igual de
// buena también vale. En los mates el rival responde y hay que llegar hasta el mate.
const exerciseCache = new Map(); // "id@updatedAt" → ejercicios de esa partida
let practiceSaveTimer = null;

// Bandos que llevabas tú en una partida guardada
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
    try { P.progress = (await (await fetch('/api/practice')).json()).exercises || {}; } catch { P.progress = {}; }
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
          list = exercisesFrom({ gameId: game.id, startFen: game.startFen, moves, results, info, colors })
            .map(x => ({ ...x, opponent: sideName(game, other(x.color)), when }));
        }
      } catch (err) {
        console.error(`[practicar] ${e.id}: ${err.message}`);
      }
      exerciseCache.set(key, list);
    }
    all.push(...list);
  }
  P.list = dedupe(all);
  P.loading = false;
}

async function enterPractice() {
  S.bot.token++; // un bot de la partida abierta no mueve mientras practicas
  S.bot.thinking = false;
  await loadExercises();
  if (S.view !== 'practice') return;
  const P = S.practice;
  if (!P.cur || !P.list.some(ex => ex.id === P.cur.ex.id)) startExercise(pickNext(P.list, P.progress, { group: P.group }));
  else renderPractice();
}

function startExercise(ex) {
  S.practice.cur = ex && {
    ex, fen: ex.fen, last: undefined, stepFen: ex.fen, stepLast: undefined,
    n: ex.mateIn, pv: ex.pv, pvIdx: 0, target: ex.score, moves: [],
    wrong: 0, hint: 0, done: false, busy: false, shapes: [], feedback: null,
  };
  updateBoard();
  renderPractice();
}

const nextExercise = () => startExercise(pickNext(S.practice.list || [], S.practice.progress || {}, { group: S.practice.group, exclude: S.practice.cur?.ex.id }));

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
    fen: cur.fen, orientation: colorName(cur.ex.color), turnColor: turn, lastMove: cur.last,
    check: c.inCheck() ? turn : false,
    movable: { free: false, color: canMove ? turn : undefined, dests: canMove ? legalDests(c) : new Map() },
  });
  cg.setAutoShapes(cur.shapes);
}

// ¿Puede el motor comprobar jugadas ahora? (no si está analizando partidas o la partida abierta)
const engineFree = () => engine.ws.readyState === WebSocket.OPEN && !S.batch && !S.review?.running;

function evalFen(fen, depth = 16) {
  return new Promise(resolve => {
    let last = null;
    const timer = setTimeout(() => resolve(null), 20000);
    engine.analyze(fen, { multipv: 1, depth }, info => { if (!info.multipv || info.multipv === 1) last = info; }, () => { clearTimeout(timer); resolve(last); });
  });
}

async function practiceMove(rec) {
  const cur = S.practice.cur;
  if (!cur || cur.done || cur.busy) return updateBoard();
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
  // Otra jugada: la comprueba Stockfish
  if (!engineFree()) {
    return practiceWrong(`Esa no es la jugada que encontró Stockfish${S.batch ? ' (mientras analiza tus partidas no puede comprobar otras)' : ''}.`);
  }
  cur.busy = true;
  cur.feedback = { type: 'info', html: 'Comprobando tu jugada…' };
  updateBoard();
  renderPractice();
  const res = await evalFen(rec.fen);
  if (S.practice.cur !== cur) return;
  cur.busy = false;
  const v = judge({ kind: cur.ex.kind, color: cur.ex.color, n: cur.n, target: cur.target, after: res?.score });
  if (!v.ok) return practiceWrong(v.text);
  if (cur.ex.kind !== 'mate' || !res.pv?.[0]) return solvePractice();
  // Sigue el mate por otro camino: desde aquí manda la línea del motor
  cur.pv = res.pv;
  cur.pvIdx = 1;
  cur.n = v.remaining;
  opponentReply(res.pv[0]);
}

async function opponentReply(uci) {
  const cur = S.practice.cur;
  cur.busy = true;
  cur.feedback = { type: 'ok', html: `¡Bien! Ahora responde el rival… y te queda mate en ${cur.n}.` };
  updateBoard();
  renderPractice();
  await sleep(700);
  if (S.practice.cur !== cur) return;
  const rec = applyMove(cur.fen, uci);
  cur.busy = false;
  if (!rec) return solvePractice();
  cur.fen = cur.stepFen = rec.fen;
  cur.last = cur.stepLast = [rec.from, rec.to];
  cur.moves.push(rec.san);
  cur.feedback = { type: 'ok', html: `¡Bien! El rival jugó ${esc(rec.san)}. Sigue: mate en ${cur.n}.` };
  updateBoard();
  renderPractice();
}

function practiceWrong(text) {
  const cur = S.practice.cur;
  cur.wrong++;
  cur.busy = true;
  cur.feedback = { type: 'bad', html: `✗ ${esc(text)} Prueba otra vez.` };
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

const playedNote = ex => `<p class="played-note">En la partida se jugó <strong>${esc(moveLabel(ex.fen, ex.playedSan))}</strong>${ex.bad ? `: ${esc(ex.bad)}` : "."}</p>`;

function solvePractice() {
  const cur = S.practice.cur, ex = cur.ex;
  cur.done = true;
  cur.busy = false;
  const firstTry = cur.wrong === 0 && cur.hint < 2;
  saveAttempt(ex.id, firstTry);
  const sameAsBest = cur.moves[0] === ex.bestSan;
  const why = ex.better ? `${esc(ex.bestSan)} ${esc(ex.better)}.` : '';
  cur.feedback = {
    type: 'ok',
    html: `<strong>✓ ¡Correcto!</strong>${firstTry ? '' : ' Como no salió a la primera, volverá a aparecer para repasarlo.'}`
      + (why ? `<p>${sameAsBest ? why : `Encontraste otra jugada que también sirve. Stockfish prefería ${why}`}</p>` : '')
      + playedNote(ex),
  };
  updateBoard();
  renderPractice();
}

function showPracticeSolution() {
  const cur = S.practice.cur;
  if (!cur || cur.done || cur.busy) return;
  const ex = cur.ex;
  cur.done = true;
  saveAttempt(ex.id, false);
  cur.fen = cur.stepFen;
  cur.last = cur.stepLast;
  const move = cur.pv?.[cur.pvIdx] || ex.best;
  const rec = applyMove(cur.fen, move);
  cur.shapes = [{ orig: move.slice(0, 2), dest: move.slice(2, 4), brush: 'green' }];
  const first = cur.fen === ex.fen;
  cur.feedback = {
    type: 'info',
    html: `La solución era <strong>${esc(rec?.san || move)}</strong>${first && ex.better ? `: ${esc(ex.better)}` : ''}. Este ejercicio volverá a salir para que lo repases.` + playedNote(ex),
  };
  updateBoard();
  renderPractice();
}

function practiceHint() {
  const cur = S.practice.cur;
  if (!cur || cur.done || cur.busy) return;
  cur.hint++;
  const move = cur.pv?.[cur.pvIdx];
  if (cur.hint >= 2 && move) {
    cur.shapes = [{ orig: move.slice(0, 2), brush: 'yellow' }];
    cur.feedback = { type: 'info', html: `Mueve la pieza marcada en <strong>${move.slice(0, 2)}</strong>.` };
  } else {
    cur.feedback = { type: 'info', html: esc(KINDS[cur.ex.kind].hint(cur.n)) };
  }
  updateBoard();
  renderPractice();
}

function saveAttempt(id, firstTry) {
  const P = S.practice;
  P.progress = recordAttempt(P.progress || {}, id, firstTry);
  clearTimeout(practiceSaveTimer);
  practiceSaveTimer = setTimeout(() => {
    fetch('/api/practice', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ exercises: P.progress }) })
      .then(r => { if (!r.ok) throw new Error(r.status); })
      .catch(err => showError(`No se pudo guardar tu progreso en Practicar (${err.message}).`));
  }, 300);
}

async function openExerciseGame() {
  const ex = S.practice.cur?.ex;
  if (!ex) return;
  await openSaved(ex.gameId);
  if (S.game.id !== ex.gameId) return;
  S.ply = ex.ply + 1; // la jugada que se hizo, con su comentario y la flecha de la mejor
  S.variation = null;
  refresh();
}

function renderPractice() {
  if (S.view !== 'practice') return;
  const P = S.practice, cur = P.cur;
  document.querySelectorAll('#practiceFilter button').forEach(b => b.classList.toggle('active', b.dataset.group === P.group));
  const show = (id, on) => $(id).classList.toggle('hidden', !on);
  if (!P.list) {
    $('practiceStats').textContent = 'Buscando ejercicios en tus partidas…';
    show('practiceBox', false);
    return;
  }
  const c = countStatus(P.list.filter(ex => inGroup(ex, P.group)), P.progress);
  $('practiceStats').innerHTML = c.total
    ? `${c.total} ejercicios · <strong>${c.solved + c.mastered}</strong> resueltos · ${c.review} por repasar · ${c.new} sin intentar`
    : '';
  show('practiceBox', true);
  show('practiceButtons', !!cur);
  show('btnPracticeOpen', !!cur);
  if (!cur) {
    $('practiceSource').textContent = '';
    $('practiceTask').innerHTML = P.list.length
      ? 'No hay ejercicios de este tipo todavía. Elige otro tipo arriba.'
      : 'Todavía no hay ejercicios. Salen de tus partidas analizadas: en la pestaña <strong>Partida</strong>, importa tus partidas o juega contra un bot y pulsa <strong>★ Analizar</strong>.';
    $('practiceFeedback').innerHTML = '';
    return;
  }
  const ex = cur.ex;
  const day = new Date(`${ex.when}T12:00`).toLocaleDateString('es', { dateStyle: 'medium' });
  $('practiceSource').textContent = `De tu partida contra ${ex.opponent} · ${day} · jugada ${ex.moveNumber}`;
  $('practiceTask').innerHTML = cur.done ? ''
    : `Juegas con <strong>${ex.color === 'w' ? 'blancas' : 'negras'}</strong>. ${cur.stepFen === ex.fen ? 'Encuentra la mejor jugada.' : `Sigue hasta dar mate (mate en ${cur.n}).`}`;
  const fb = cur.feedback;
  $('practiceFeedback').className = `practice-feedback ${fb?.type || ''}`;
  $('practiceFeedback').innerHTML = fb?.html || '';
  $('btnPracticeHint').disabled = cur.done || cur.busy || cur.hint >= 2;
  $('btnPracticeSolution').disabled = cur.done || cur.busy;
  $('btnPracticeNext').textContent = cur.done ? 'Siguiente ▶' : 'Saltar ▶';
}

// ---------------------------------------------------------------- Importar y analizar muchas partidas
const putGame = record => fetch(`/api/games/${record.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record) })
  .then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status); });

// Partidas del historial que conviene analizar: importadas o terminadas, sin análisis completo
const needsAnalysis = e => !e.accuracy && e.moves > 0 && (e.source === 'import' || !!e.result);

// Guarda en el historial todas las partidas de un texto PGN (sin repetir las que ya estaban)
async function importMany(text, { analyze }) {
  const pgns = splitPgn(text);
  const games = [];
  let bad = 0;
  for (const pgn of pgns) {
    try { games.push(gameFromPgn(pgn)); } catch { bad++; }
  }
  // Del dueño del archivo (el que juega en todas) se guarda su color, para verlas desde su lado
  const owner = ownerOf(games);
  // En el historial quedan ordenadas por la fecha en que se jugaron (la más reciente arriba)
  const when = g => `${playedDate(g) || ''} ${g.headers.EndTime || g.headers.UTCTime || ''}`;
  const ordered = games.map((g, i) => ({ g, i })).sort((a, b) => when(a.g).localeCompare(when(b.g)) || a.i - b.i);
  const known = new Set((await fetchHistory()).flatMap(e => [e.key, e.link]).filter(Boolean));
  const base = Date.now() - ordered.length;
  const added = [];
  let repeated = 0;
  toast(`Importando ${games.length} partidas…`, 60000);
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
    toast(`No se pudieron guardar todas las partidas: ${err.message}`, 6000);
  }
  const parts = [`Se importaron ${added.length} ${added.length === 1 ? 'partida' : 'partidas'}`];
  if (repeated) parts.push(`${repeated} ya ${repeated === 1 ? 'estaba' : 'estaban'} en tu historial`);
  if (bad) parts.push(`${bad} no se ${bad === 1 ? 'pudo' : 'pudieron'} leer`);
  toast(parts.join(' · '), 6000);
  toggleHistory(true);
  if (analyze && added.length) analyzeAll(added);
}

// Analiza varias partidas del historial, una tras otra, sin tener que abrirlas
async function analyzeAll(ids) {
  if (S.batch || !ids.length) return;
  stopReview();
  engine.stop(); // libera el motor del análisis en vivo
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
      console.error(`[analizar todas] ${ids[batch.index]}: ${err.message}`);
    }
    if (S.history.open) refreshHistory();
  }
  S.batch = null;
  renderBatch();
  toast(batch.stopped
    ? `Análisis detenido: ${batch.finished} de ${batch.total} partidas listas. Para seguir, pulsa "Analizar las que faltan" en el historial.`
    : `Listo: ${batch.finished} ${batch.finished === 1 ? 'partida analizada' : 'partidas analizadas'}.`, 7000);
  if (S.history.open) refreshHistory();
  S.live = {};
  refresh();
}

async function analyzeSaved(id, batch) {
  const r = await fetch(`/api/games/${id}`);
  if (!r.ok) return; // la borraron mientras tanto
  let game = parseGame(await r.json());
  const pending = pendingAnalysis(game, batch.depth);
  batch.current = { title: game.title || defaultTitle(game), done: 0, total: pending.length };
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
      // Está abierta: el análisis se suma a la que se ve y se guarda desde ahí
      S.game = recordAnalysis(S.game, entries, batch.depth);
      recomputeAnalysis();
      refresh();
      await saveNow();
      if (isFullyAnalyzed(S.game)) batch.finished++;
      return;
    }
    // Sin cambiar la fecha: el historial no se reordena por analizar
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
  el.querySelector('.batch-text').textContent = `Analizando tus partidas: ${Math.min(b.index + 1, b.total)} de ${b.total}`
    + (c ? ` · ${c.title}${c.total ? ` (${c.done}/${c.total})` : ''}` : '');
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
    $('userInput').focus();
  } else {
    renderPgnCount();
    $('pgnInput').focus();
  }
}

async function searchGames(user) {
  const src = importState.src;
  storageSet(`user-${src}`, user);
  const list = $('gameList');
  list.innerHTML = '<div class="loading">Buscando partidas…</div>';
  try {
    const r = await fetch(`/api/${src}/${encodeURIComponent(user)}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Error');
    if (!data.length) { list.innerHTML = '<div class="loading">No se encontraron partidas.</div>'; return; }
    importState.games = data;
    const lower = user.toLowerCase();
    const speeds = { bullet: 'Bala', blitz: 'Blitz', rapid: 'Rápida', daily: 'Diaria', classical: 'Clásica', correspondence: 'Correspondencia', ultraBullet: 'UltraBala' };
    list.innerHTML = data.map((g, i) => {
      const me = g.white.name.toLowerCase() === lower ? g.white : g.black.name.toLowerCase() === lower ? g.black : null;
      const res = !me ? '' : me.result === 'win' ? 'win' : ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient', 'draw'].includes(me.result) ? 'draw' : 'loss';
      const resText = { win: 'Victoria', loss: 'Derrota', draw: 'Tablas' }[res] || '';
      return `<button type="button" class="game-item ${res}" data-game="${i}">
        <div class="players">♔ ${esc(g.white.name)} <span class="r">(${g.white.rating ?? '?'})</span> vs ♚ ${esc(g.black.name)} <span class="r">(${g.black.rating ?? '?'})</span></div>
        <div class="res">${resText}</div>
        <div class="meta">${speeds[g.speed] || g.speed} · ${new Date(g.date).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}</div>
      </div>`;
    }).join('');
  } catch (err) {
    list.innerHTML = `<div class="loading">⚠ ${esc(err.message)}</div>`;
  }
}

async function loadImported(i) {
  const g = importState.games[i];
  const user = $('userInput').value.trim().toLowerCase();
  const orientation = g.black.name.toLowerCase() === user ? 'black' : 'white';
  $('importDialog').close();
  try {
    // El enlace de la partida identifica si ya está en el historial
    const pgn = /\[Link "/.test(g.pgn) || !g.url ? g.pgn : `[Link "${g.url}"]\n${g.pgn}`;
    if (await importPgn(pgn, { orientation })) startReview();
  } catch (err) {
    showError(`No se pudo leer la partida (${err.message}).`);
  }
}

// Cuántas partidas tiene lo pegado: con varias, los botones dicen que se importan todas
function renderPgnCount() {
  const text = $('pgnInput').value.trim();
  const n = text && !validateFen(text).ok ? splitPgn(text).length : 0;
  $('pgnCount').textContent = n > 1 ? `Hay ${n} partidas: se guardan todas en tu historial. Analizarlas todas tarda (más o menos un minuto por partida); mientras tanto puedes seguir usando la app y detenerlo cuando quieras.` : '';
  $('btnLoadPgn').textContent = n > 1 ? `Importar las ${n} y analizarlas` : 'Cargar y revisar';
  $('btnLoadPgnOnly').textContent = n > 1 ? 'Solo importarlas' : 'Solo cargar';
}

async function loadPgnFile(file) {
  if (!file) return;
  try {
    $('pgnInput').value = await file.text();
    renderPgnCount();
    $('pgnFileName').textContent = file.name;
  } catch (err) {
    showError(`No se pudo leer el archivo (${err.message}). Comprueba que sea un archivo .pgn de texto.`);
  }
}

function pgnError(text) {
  $('pgnError').textContent = text || '';
  $('pgnError').classList.toggle('hidden', !text);
}

async function loadPgnFromDialog(review) {
  const text = $('pgnInput').value.trim();
  pgnError('');
  if (!text) return pgnError('Pega primero el PGN o el FEN, o abre un archivo .pgn.');
  // Check it before closing, so a mistake can be fixed right there
  if (!validateFen(text).ok) {
    const bad = splitPgn(text).findIndex(p => { try { gameFromPgn(p); return false; } catch { return true; } });
    const n = splitPgn(text).length;
    if (n <= 1 && bad === 0) return pgnError('Esto no es un PGN ni un FEN válido. Copia la partida completa: el PGN empieza con líneas como [Event "…"] y sigue con las jugadas (1. e4 e5…).');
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
    pgnError('Esto no es un PGN ni un FEN válido. Copia la partida completa: el PGN empieza con líneas como [Event "…"] y sigue con las jugadas (1. e4 e5…).');
  }
}

// ---------------------------------------------------------------- Eventos
document.querySelectorAll('.topbar .tabs button').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
$('btnFirst').onclick = () => navigate('first');
$('btnPrev').onclick = () => navigate('prev');
$('btnNext').onclick = () => navigate('next');
$('btnLast').onclick = () => navigate('last');
$('btnFlip').onclick = () => { S.orientation = S.orientation === 'white' ? 'black' : 'white'; refresh(); };

$('engineToggle').onchange = e => { S.engineOn = e.target.checked; S.live = {}; if (!S.engineOn) stopEngine(); refresh(); };
$('multipv').onchange = e => { S.multipv = +e.target.value; scheduleLive(); };
$('liveDepth').onchange = e => { S.liveDepth = e.target.value ? +e.target.value : null; scheduleLive(); };

$('pvLines').addEventListener('click', e => {
  const mv = e.target.closest('.mv');
  if (!mv) return;
  const line = S.live.lines[+mv.dataset.line];
  if (line) playLine(line.pv.slice(0, +mv.dataset.idx + 1));
});

$('btnReview').onclick = startReview;
$('reviewDepth').onchange = renderReviewButton;
$('btnImport').onclick = openImport;
$('gameTitle').onchange = e => renameCurrent(e.target.value);
$('gameTitle').onkeydown = e => {
  if (e.key === 'Enter') e.target.blur();
  if (e.key === 'Escape') { e.target.value = S.game.title || defaultTitle(S.game); e.target.blur(); }
};
$('gameTitle').onfocus = e => e.target.select();
$('btnCopyPgn').onclick = async () => {
  try { await navigator.clipboard.writeText(buildPgn()); toast('PGN copiado'); } catch { showError('No se pudo copiar el PGN al portapapeles.'); }
};

$('moveList').addEventListener('click', e => {
  const m = e.target.closest('[data-ply]');
  if (m) gotoPly(+m.dataset.ply);
});
$('variation').addEventListener('click', e => {
  if (e.target.id === 'btnExitVar') { const base = S.variation.basePly; S.variation = null; S.ply = base; refresh(); return maybeBotMove(); }
  const m = e.target.closest('[data-vply]');
  if (m) { S.variation.ply = +m.dataset.vply; refresh(); }
});
$('graph').addEventListener('click', e => {
  const n = S.game.moves.length;
  if (n) gotoPly(Math.round((e.offsetX / e.currentTarget.clientWidth) * n));
});

// Partida: lados y botones de juego
$('sideW').onchange = e => changeSide('w', e.target.value);
$('sideB').onchange = e => changeSide('b', e.target.value);
$('btnHint').onclick = () => {
  if (S.batch) return toast('El motor está analizando tus partidas del historial. Espera a que termine o pulsa "Detener" abajo.', 5000);
  S.bot.hint = true; S.live = {}; refresh();
};
$('btnUndo').onclick = undoMove;
$('btnResign').onclick = () => { if (confirm('¿Seguro que quieres rendirte?')) resign(); };
$('btnPause').onclick = () => { S.bot.paused = !S.bot.paused; if (S.bot.paused) { S.bot.token++; S.bot.thinking = false; } refresh(); maybeBotMove(); };

// Nueva partida
$('newSideW').onchange = e => { S.setup.w = e.target.value; renderNewGame(); };
$('newSideB').onchange = e => { S.setup.b = e.target.value; renderNewGame(); };
$('btnSwapSides').onclick = () => { [S.setup.w, S.setup.b] = [S.setup.b, S.setup.w]; renderNewGame(); };
$('btnRandomSides').onclick = () => { if (Math.random() < 0.5) [S.setup.w, S.setup.b] = [S.setup.b, S.setup.w]; renderNewGame(); };
$('eloSlider').oninput = e => { S.setup.customElo = +e.target.value; $('eloValue').textContent = S.setup.customElo; renderNewGame(); };
$('btnStart').onclick = startNewGame;

// Armar el tablero: clic en la paleta elige la pieza (pincel); arrastrar la pone donde la sueltes
for (const id of ['paletteW', 'paletteB']) {
  const start = e => {
    const p = e.target.closest('piece');
    if (!p || !S.edit) return;
    if (e.cancelable) e.preventDefault();
    cg.dragNewPiece({ role: p.dataset.role, color: p.dataset.color }, e, true);
  };
  $(id).addEventListener('mousedown', start);
  $(id).addEventListener('touchstart', start, { passive: false });
  $(id).addEventListener('click', e => {
    const p = e.target.closest('piece');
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
  toast('Posición copiada de la partida');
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
  if (!parts) return toast('Ese FEN no se puede leer');
  $('editFen').blur();
  loadEditParts(parts);
};
$('editFen').onkeydown = e => { if (e.key === 'Enter') $('btnFenApply').click(); };

// Historial
$('btnHistory').onclick = () => toggleHistory();
$('historyClose').onclick = () => toggleHistory(false);
$('historyBackdrop').onclick = () => toggleHistory(false);
$('historySearch').oninput = e => { S.history.filter = e.target.value; renderHistory(); };
$('historyList').addEventListener('click', e => {
  const item = e.target.closest('[data-id]');
  if (!item) return;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'delete') deleteSaved(item.dataset.id);
  else if (act === 'rename') startHistoryRename(item);
  else if (e.target.closest('.h-rename')) return;
  else openSaved(item.dataset.id);
});

// Importación
$('importTabs').addEventListener('click', e => { const b = e.target.closest('[data-src]'); if (b) selectImportTab(b.dataset.src); });
$('importClose').onclick = () => $('importDialog').close();
$('userForm').onsubmit = e => { e.preventDefault(); const u = $('userInput').value.trim(); if (u) searchGames(u); };
$('gameList').addEventListener('click', e => { const g = e.target.closest('[data-game]'); if (g) loadImported(+g.dataset.game); });
$('btnLoadPgn').onclick = () => loadPgnFromDialog(true);
$('btnLoadPgnOnly').onclick = () => loadPgnFromDialog(false);
$('pgnInput').addEventListener('input', () => { renderPgnCount(); pgnError(''); });
$('btnPgnFile').onclick = () => $('pgnFile').click();
$('pgnFile').onchange = e => { loadPgnFile(e.target.files[0]); e.target.value = ''; };
$('btnBatchStop').onclick = stopBatch;

// Settings
$('btnSettings').onclick = openSettings;
$('settingsClose').onclick = () => $('settingsDialog').close();
$('settingsDialog').addEventListener('change', e => {
  if (e.target.name === 'language') {
    setLanguage(e.target.value);
    saveSettings({ language: e.target.value });
  }
});
document.addEventListener('keydown', e => {
  if (e.ctrlKey && e.key === ',') { e.preventDefault(); openSettings(); }
});
// A language change redraws everything that has text, without reloading
onLanguageChange(() => {
  applyStaticTexts();
  refresh();
  renderHistory();
  if (S.view === 'new') renderNewGame();
  renderPractice();
});
$('btnPracticeHint').onclick = practiceHint;
$('btnPracticeSolution').onclick = showPracticeSolution;
$('btnPracticeNext').onclick = nextExercise;
$('btnPracticeOpen').onclick = openExerciseGame;
$('practiceFilter').addEventListener('click', e => {
  const b = e.target.closest('[data-group]');
  if (!b || b.dataset.group === S.practice.group) return;
  S.practice.group = b.dataset.group;
  nextExercise();
});
$('btnAnalyzeMissing').onclick = () => analyzeAll(S.history.list.filter(needsAnalysis).map(e => e.id));

// Teclado y rueda del ratón
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.history.open && !$('importDialog').open && !e.target.matches('.h-rename')) { e.preventDefault(); return toggleHistory(false); }
  if (e.target.matches('input, textarea, select') || $('importDialog').open) return;
  if (e.key === 'Escape' && S.edit?.brush) return setBrush(null);
  const keys = { ArrowLeft: 'prev', ArrowRight: 'next', ArrowUp: 'first', ArrowDown: 'last' };
  if (keys[e.key] && S.view === 'game') { e.preventDefault(); navigate(keys[e.key]); }
  else if (e.key === 'f' || e.key === 'F') $('btnFlip').click();
  else if (e.key === 'h' || e.key === 'H') { e.preventDefault(); toggleHistory(); }
});
document.querySelector('.board-wrap').addEventListener('wheel', e => {
  if (S.view !== 'game') return;
  e.preventDefault();
  navigate(e.deltaY > 0 ? 'next' : 'prev');
}, { passive: false });
window.addEventListener('resize', () => renderGraph());
// Que no se pierda lo último al cerrar la ventana
window.addEventListener('beforeunload', () => {
  if (!saveTimer || !worthSaving(S.game)) return;
  const record = withSummary(S.game, { accuracy: isFullyAnalyzed(S.game) && S.analysis ? S.analysis.accuracy : null, opening: S.analysis?.opening ?? null });
  fetch(`/api/games/${S.game.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record), keepalive: true });
});

// Estado del motor y de los recursos del PC
let resources = null;

function renderStatus() {
  const el = $('engineStatus');
  const ok = engine.ws.readyState === WebSocket.OPEN;
  el.classList.toggle('ok', ok);
  if (!ok) { el.lastElementChild.textContent = 'Sin conexión con el servidor…'; return; }
  const r = resources;
  el.lastElementChild.textContent = r
    ? `${status?.engine ?? 'Stockfish'} · ${r.own ? `usando ${r.own}` : 'en reposo'} · disponibles ${r.threads}/${r.ncpu} hilos · otros programas ${r.otherPct}%`
    : 'Conectado';
}

engine.onStatus = ok => {
  if (!ok) stopBatch();
  if (ok) {
    const saved = storageGet('maxCpu');
    if (saved) { $('maxCpu').value = saved; engine.setMaxCpu(+saved); }
    S.live = {};
    scheduleLive();
    maybeBotMove();
  }
  renderStatus();
};
engine.onResources = r => { resources = r; renderStatus(); };
$('maxCpu').onchange = e => { storageSet('maxCpu', e.target.value); engine.setMaxCpu(+e.target.value); };

// ---------------------------------------------------------------- App de escritorio: actualización y ayuda
// La actualización se descarga sola en segundo plano; cuando está lista aparece un botón verde
// junto a los botones de la ventana, y solo al pulsarlo se instala y la app se vuelve a abrir.
const desktop = window.desktop; // lo expone electron/preload.cjs; no existe en el navegador

// Ancho de los botones de Windows (minimizar, maximizar, cerrar), para no tapar nada con ellos
function fitTitlebar() {
  const wco = navigator.windowControlsOverlay;
  const r = wco?.visible ? wco.getTitlebarAreaRect() : null;
  if (r?.width) document.documentElement.style.setProperty('--controls-w', `${Math.max(0, window.innerWidth - r.x - r.width)}px`);
}

function renderUpdate(u) {
  const btn = $('btnUpdate');
  const ready = u?.state === 'ready';
  btn.classList.toggle('hidden', !ready);
  if (ready) btn.title = `Hay una versión nueva (${u.version}) lista para instalar. Haz clic para actualizar: la app se cierra y se vuelve a abrir sola.`;
}

async function installUpdate() {
  const btn = $('btnUpdate');
  btn.disabled = true;
  toast('Instalando la actualización… La app se cerrará y se volverá a abrir sola.', 15000);
  await saveNow(); // que no se pierda la partida abierta
  if (!(await desktop.installUpdate())) {
    btn.disabled = false;
    showError('No se pudo instalar la actualización. Se volverá a intentar al cerrar la app.');
  }
}

async function checkUpdatesNow() {
  toast('Buscando actualizaciones…', 15000);
  const u = await desktop.checkUpdates();
  const msg = {
    ready: `La versión ${u.version} ya está descargada: pulsa el botón verde de arriba a la derecha para instalarla.`,
    downloading: `Hay una versión nueva (${u.version}). Se está descargando; cuando esté lista aparecerá un botón verde arriba a la derecha.`,
    none: `Tienes la última versión${status?.version ? ` (${status.version})` : ''}.`,
    error: 'No se pudo buscar actualizaciones. Revisa tu conexión a internet e inténtalo más tarde.',
  }[u.state] || 'Las actualizaciones solo funcionan en la app instalada.';
  toast(msg, 6000);
}

function toggleHelp(open = $('helpMenu').classList.contains('hidden')) {
  $('helpMenu').classList.toggle('hidden', !open);
  $('btnHelp').setAttribute('aria-expanded', String(open));
}

if (desktop) {
  document.body.classList.add('desktop');
  fitTitlebar();
  navigator.windowControlsOverlay?.addEventListener('geometrychange', fitTitlebar);
  window.addEventListener('resize', fitTitlebar);
  desktop.updateState().then(renderUpdate).catch(() => {});
  desktop.onUpdate(renderUpdate);
  $('btnUpdate').onclick = installUpdate;
  $('btnHelp').onclick = e => { e.stopPropagation(); toggleHelp(); };
  $('helpMenu').onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    toggleHelp(false);
    if (act === 'check') checkUpdatesNow();
    if (act === 'logs') desktop.openLogs();
    if (act === 'project') desktop.openProject();
  };
  document.addEventListener('click', e => { if (!e.target.closest('.help-menu')) toggleHelp(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleHelp(false); });
}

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
  $('eloSlider').max = s.eloMax;
  renderStatus();
}).catch(() => {});

recomputeAnalysis();
refresh();
