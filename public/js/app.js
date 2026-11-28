import { Chess, validateFen } from 'chess.js';
import { Chessground } from 'chessground';
import { EngineClient } from './engine.js';
import { winPct, formatScore, analyzeGame, CLASSES, CLASS_ORDER } from './eval.js';
import { classIcon } from './icons.js';
import { explainMove } from './explain.js';

const $ = id => document.getElementById(id);
const START_FEN = new Chess().fen();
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

// ---------------------------------------------------------------- Estado
const S = {
  mode: 'analysis',
  orientation: 'white',
  game: { startFen: START_FEN, moves: [], headers: {} }, // moves: {san, uci, from, to, fen, color}
  ply: 0,
  variation: null, // { basePly, moves: [], ply } — exploración fuera de la línea principal
  review: null,    // { depth, results: [], info: [], running, done }
  live: {},        // análisis en vivo: { fen, multipv, depth, lines, done }
  engineOn: true,
  multipv: 3,
  liveDepth: 30,
  play: null,      // partida contra bot
  setup: { bot: BOTS[3], color: 'random' },
};

// ---------------------------------------------------------------- Utilidades de ajedrez
const uciToObj = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const toRecord = m => ({ san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to, fen: m.after, color: m.color });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const colorName = c => (c === 'w' ? 'white' : 'black');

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

function gameOverText(c) {
  if (c.isCheckmate()) return `Jaque mate — ganan las ${c.turn() === 'w' ? 'negras' : 'blancas'}`;
  if (c.isStalemate()) return 'Tablas por rey ahogado';
  if (c.isInsufficientMaterial()) return 'Tablas por material insuficiente';
  if (c.isThreefoldRepetition()) return 'Tablas por triple repetición';
  return 'Tablas';
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const badge = cls => `<span class="badge" title="${CLASSES[cls].label}">${classIcon(cls)}</span>`;

function toast(text, ms = 2600) {
  const t = $('toast');
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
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
});

function mainFen(ply) {
  return ply === 0 ? S.game.startFen : S.game.moves[ply - 1].fen;
}

// Posición que se está mostrando y la última jugada hecha para llegar a ella.
function current() {
  if (S.mode === 'play') {
    const p = S.play;
    if (!p) return { fen: START_FEN };
    return { fen: p.ply === 0 ? p.startFen : p.moves[p.ply - 1].fen, last: p.moves[p.ply - 1] };
  }
  const v = S.variation;
  if (v) return { fen: v.moves[v.ply - 1].fen, last: v.moves[v.ply - 1] };
  return { fen: mainFen(S.ply), last: S.game.moves[S.ply - 1] };
}

function updateBoard() {
  const node = current();
  const c = new Chess(node.fen);
  const turn = colorName(c.turn());
  let movable;
  if (S.mode === 'analysis') movable = turn;
  else {
    const p = S.play;
    if (p && !p.over && !p.thinking && p.ply === p.moves.length && turn === p.color) movable = turn;
  }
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
  const shapes = [];
  const fen = current().fen;
  const liveHere = S.live.fen === fen;
  if (S.mode === 'analysis') {
    if (S.engineOn && liveHere) {
      S.live.lines.slice(0, 3).forEach((l, i) => {
        if (l?.pv?.[0]) shapes.push({ orig: l.pv[0].slice(0, 2), dest: l.pv[0].slice(2, 4), brush: i === 0 ? 'paleBlue' : 'paleGrey', modifiers: { lineWidth: i === 0 ? 12 : 7 } });
      });
    }
    // En la revisión: símbolo de la jugada y flecha verde con lo que había que jugar
    const info = !S.variation && S.ply > 0 && S.review?.info[S.ply - 1];
    if (info) {
      const m = S.game.moves[S.ply - 1];
      shapes.push({ orig: m.to, customSvg: { html: badgeSvg(info.cls) } });
      if (['inaccuracy', 'mistake', 'miss', 'blunder'].includes(info.cls) && info.best) {
        shapes.push({ orig: info.best.slice(0, 2), dest: info.best.slice(2, 4), brush: 'green' });
      }
    }
  } else if (S.play?.hint && liveHere && S.live.lines[0]?.pv?.[0]) {
    const u = S.live.lines[0].pv[0];
    shapes.push({ orig: u.slice(0, 2), dest: u.slice(2, 4), brush: 'green' });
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
  const fen = current().fen;
  const piece = new Chess(fen).get(orig);
  let promotion;
  if (piece?.type === 'p' && (dest[1] === '8' || dest[1] === '1')) {
    promotion = await pickPromotion(piece.color);
    if (!promotion) return refresh();
  }
  const rec = applyMove(fen, { from: orig, to: dest, promotion });
  if (!rec) return refresh();
  if (S.mode === 'play') playUserMove(rec);
  else { analysisMove(rec); refresh(); }
}

// ---------------------------------------------------------------- Movimiento en modo análisis
function analysisMove(rec) {
  const g = S.game, v = S.variation;
  if (!v) {
    const next = g.moves[S.ply];
    if (next && next.uci === rec.uci) S.ply++;
    else if (!next && !S.review) { g.moves.push(rec); S.ply++; }
    else S.variation = { basePly: S.ply, moves: [rec], ply: 1 };
  } else {
    const next = v.moves[v.ply];
    if (next && next.uci === rec.uci) v.ply++;
    else { v.moves.length = v.ply; v.moves.push(rec); v.ply++; }
  }
}

// Juega una secuencia de jugadas UCI desde la posición actual.
function playLine(ucis) {
  for (const u of ucis) {
    const rec = applyMove(current().fen, u);
    if (!rec) break;
    analysisMove(rec);
  }
  refresh();
}

function navigate(to) {
  if (S.mode === 'play') {
    const p = S.play;
    if (!p) return;
    const n = p.moves.length;
    p.ply = to === 'first' ? 0 : to === 'last' ? n : Math.max(0, Math.min(n, p.ply + (to === 'next' ? 1 : -1)));
    return refresh();
  }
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
  refresh();
}

function gotoPly(ply) {
  S.variation = null;
  S.ply = Math.max(0, Math.min(S.game.moves.length, ply));
  refresh();
}

// ---------------------------------------------------------------- Análisis en vivo
let liveTimer, renderQueued = false;

function wantLive() {
  if (S.mode === 'analysis') return S.engineOn && !S.review?.running;
  return !!S.play && (S.play.hint || $('showEvalPlay').checked);
}

function scheduleLive() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(startLive, 60);
}

function startLive() {
  if (!wantLive()) {
    if (S.live.fen) {
      if (!S.review?.running) engine.stop();
      S.live = {};
      renderLiveSoon();
    }
    return;
  }
  const fen = current().fen;
  const multipv = S.mode === 'analysis' ? S.multipv : 1;
  const depth = S.mode === 'analysis' ? S.liveDepth : 22;
  if (S.live.fen === fen && S.live.multipv === multipv && S.live.depth === depth) return;
  const live = { fen, multipv, depth, lines: [], done: false };
  S.live = live;
  if (new Chess(fen).isGameOver()) {
    engine.stop();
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
  if (S.mode !== 'analysis') return;
  const box = $('pvLines'), meta = $('engineMeta');
  const fen = current().fen;
  const c = new Chess(fen);
  if (!S.engineOn) { box.innerHTML = '<div class="pv-empty">Motor apagado</div>'; meta.textContent = 'apagado'; return; }
  if (S.review?.running) { box.innerHTML = '<div class="pv-empty">Revisando la partida…</div>'; meta.textContent = 'revisión en curso'; return; }
  if (c.isGameOver()) { box.innerHTML = `<div class="pv-empty">${gameOverText(c)}</div>`; meta.textContent = 'fin de la partida'; return; }
  const L = S.live;
  const lines = L.fen === fen ? L.lines.filter(Boolean) : [];
  const top = lines[0];
  meta.textContent = top
    ? `Prof. ${top.depth}${L.done ? '' : '…'} · ${fmtNps(top.nps)}`
    : 'calculando…';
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
  if (S.live.fen === fen && S.live.lines[0]?.score) return S.live.lines[0].score;
  if (S.mode === 'analysis' && !S.variation) return S.review?.results[S.ply]?.score ?? null;
  return null;
}

function renderEvalBar() {
  const bar = $('evalbar'), label = $('evalLabel');
  const visible = S.mode === 'analysis' || $('showEvalPlay').checked;
  bar.classList.toggle('invisible', !visible);
  bar.classList.toggle('flipped', S.orientation === 'black');
  const sc = currentEval();
  const w = sc ? winPct(sc) : 50;
  $('evalFill').style.height = `${w}%`;
  label.textContent = sc ? formatScore(sc, 1).replace('+', '').replace('-', '') : '';
  // La etiqueta va del lado del bando que lleva ventaja
  const whiteAhead = w >= 50;
  const atBottom = whiteAhead === (S.orientation === 'white');
  label.style.top = atBottom ? 'auto' : '4px';
  label.style.bottom = atBottom ? '4px' : 'auto';
  label.style.color = whiteAhead ? '#222' : '#eee';
}

// ---------------------------------------------------------------- Revisión de partida
function startReview() {
  const g = S.game;
  if (!g.moves.length) return toast('No hay jugadas para revisar');
  S.variation = null;
  const fens = [g.startFen, ...g.moves.map(m => m.fen)];
  const review = { depth: +$('reviewDepth').value, results: [], info: [], running: true, done: false, total: fens.length };
  S.review = review;
  S.live = {};
  clearTimeout(liveTimer);
  let lastPaint = 0;
  engine.review(fens, review.depth, r => {
    if (S.review !== review) return;
    review.results[r.index] = r;
    renderProgress();
    // Los resultados llegan desordenados; se reclasifica la partida completa cada cierto tiempo
    if (performance.now() - lastPaint > 300) { lastPaint = performance.now(); recomputeReview(review); renderMoveList(); renderGraph(); }
  }, () => {
    if (S.review !== review) return;
    recomputeReview(review);
    review.running = false;
    review.done = true;
    toast('Revisión terminada');
    refresh();
  });
  refresh();
}

// Clasifica todas las jugadas con lo evaluado hasta ahora (Libro, Omisión, Genial, etc. dependen
// de las jugadas vecinas, por eso se recalcula la partida completa).
function recomputeReview(review) {
  const h = S.game.headers;
  const ratings = { w: parseInt(h.WhiteElo, 10), b: parseInt(h.BlackElo, 10) }; // el Elo ajusta la precisión
  review.analysis = analyzeGame({ ...S.game, ratings }, review.results, openingBook);
  review.info = review.analysis.info;
}

function stopReview() {
  if (S.review?.running) {
    S.review.running = false;
    engine.stop();
  }
}

function renderProgress() {
  const el = $('reviewProgress'), R = S.review;
  if (!R?.running) { el.classList.add('hidden'); return; }
  const done = R.results.filter(Boolean).length;
  el.classList.remove('hidden');
  el.querySelector('.bar').style.width = `${(done / R.total) * 100}%`;
  el.querySelector('span').textContent = `Analizando posición ${done} de ${R.total} (prof. ${R.depth})`;
}

function computeStats() {
  const R = S.review;
  if (!R) return null;
  const st = { w: { counts: {} }, b: { counts: {} } };
  S.game.moves.forEach((m, i) => {
    const inf = R.info[i];
    if (inf) st[m.color].counts[inf.cls] = (st[m.color].counts[inf.cls] || 0) + 1;
  });
  st.w.accuracy = R.analysis?.accuracy.w ?? null;
  st.b.accuracy = R.analysis?.accuracy.b ?? null;
  return st;
}

const headerName = (h, side) => (h[side] && h[side] !== '?' ? h[side] : side === 'White' ? 'Blancas' : 'Negras');

function renderSummary() {
  const card = $('summaryCard');
  if (!S.review?.done) return card.classList.add('hidden');
  const st = computeStats(), h = S.game.headers;
  card.classList.remove('hidden');
  const opening = S.review.analysis?.opening;
  card.innerHTML = `
    ${opening ? `<div class="opening">${badge('book')} ${esc(opening)}</div>` : ''}
    <div class="summary-players">
      <div class="who">${esc(headerName(h, 'White'))}</div><div></div><div class="who">${esc(headerName(h, 'Black'))}</div>
      <div class="acc-box white">${st.w.accuracy?.toFixed(1) ?? '–'}</div><div class="label">Precisión</div><div class="acc-box black">${st.b.accuracy?.toFixed(1) ?? '–'}</div>
    </div>
    <table class="summary-table">${CLASS_ORDER.map(cls => `
      <tr><td class="count" style="color:${CLASSES[cls].color}">${st.w.counts[cls] || 0}</td>
      <td class="name">${badge(cls)} ${CLASSES[cls].label}</td>
      <td class="count" style="color:${CLASSES[cls].color}">${st.b.counts[cls] || 0}</td></tr>`).join('')}
    </table>`;
}

function renderComment() {
  const card = $('commentCard');
  const i = S.ply - 1;
  const inf = !S.variation && i >= 0 && S.review?.info[i];
  if (!inf) return card.classList.add('hidden');
  const m = S.game.moves[i], fenBefore = mainFen(i);
  const verb = CLASSES[inf.cls].verb;
  const before = S.review.results[i]?.score, after = S.review.results[i + 1]?.score;
  let html = `<div class="title">${badge(inf.cls)} <span>${moveLabel(fenBefore, m.san)} ${verb}</span>
    <span class="evals">${formatScore(before)} → ${formatScore(after)}</span></div>`;
  // Con la partida ya decidida, perder algo de ventaja casi no cambia las probabilidades: por eso
  // una jugada floja puede salir "Excelente" o "Bien". Se explica para que no confunda.
  const moverCp = s => (s?.mate != null ? (s.win === m.color ? 10000 : -10000) : (m.color === 'w' ? s?.cp : -s?.cp));
  const cpBefore = moverCp(before), cpAfter = moverCp(after);
  if (['excellent', 'good'].includes(inf.cls) && Math.abs(cpBefore) >= 500 && cpBefore - cpAfter >= 50) {
    const lost = cpAfter <= -9000 ? 'permitir un mate' : `perder ${((cpBefore - cpAfter) / 100).toFixed(1)} peones`;
    html += `<div class="line">${cpBefore > 0 ? 'Ya ibas ganando' : 'La posición ya estaba perdida'} (${formatScore(before)}), así que ${lost} casi no cambia el resultado.</div>`;
  }
  // Por qué: causas concretas sacadas de las líneas del motor (pieza sin defensa, mate, material…)
  const why = explainMove({ fenBefore, uci: m.uci, color: m.color, cls: inf.cls, before: S.review.results[i], after: S.review.results[i + 1] });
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
  card.innerHTML = html;
  card.classList.remove('hidden');
  $('btnShowLine')?.addEventListener('click', () => {
    S.ply = i;
    playLine((inf.bestPv || [inf.best]).slice(0, 10));
  });
}

function renderGraph() {
  const card = $('graphCard'), R = S.review;
  const n = S.game.moves.length;
  if (!R || !R.results.length || !n) return card.classList.add('hidden');
  card.classList.remove('hidden');
  const svg = $('graph');
  const W = svg.clientWidth || 420, H = 100;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = i => (i / n) * W;
  const y = i => (1 - winPct(R.results[i]?.score) / 100) * H;
  const pts = [];
  for (let i = 0; i <= n && R.results[i]; i++) pts.push(`${x(i).toFixed(1)},${y(i).toFixed(1)}`);
  const lastX = x(Math.max(0, pts.length - 1)).toFixed(1);
  const area = pts.length ? `<path d="M0,${H} L${pts.join(' L')} L${lastX},${H} Z" fill="#ebe8e4"/>` : '';
  let marks = '';
  R.info.forEach((inf, i) => {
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

// ---------------------------------------------------------------- Lista de jugadas
function moveRows(moves, startFen, activeIdx, cellAttrs) {
  if (!moves.length) return '';
  const [, turn, , , , full] = startFen.split(' ');
  let num = +full || 1;
  let html = '';
  moves.forEach((m, i) => {
    if (m.color === 'w') html += `<div class="num">${num}.</div>`;
    else if (i === 0) html += `<div class="num">${num}.</div><div class="move">…</div>`;
    html += `<div class="move ${i === activeIdx ? 'active' : ''}" ${cellAttrs(i)}>${cellContent(m, i)}</div>`;
    if (m.color === 'b') num++;
  });
  return html;

  function cellContent(m, i) {
    const inf = moves === S.game.moves && S.mode === 'analysis' ? S.review?.info[i] : null;
    const showBadge = inf && ['brilliant', 'great', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(inf.cls);
    return `<span>${m.san}</span>${showBadge ? badge(inf.cls) : ''}`;
  }
}

function scrollActive(list) {
  const a = list.querySelector('.move.active');
  if (a) list.scrollTop = a.offsetTop - list.clientHeight / 2;
}

function renderMoveList() {
  const g = S.game, el = $('moveList');
  const h = g.headers;
  $('gameTitle').textContent = h.White || h.Black ? `${headerName(h, 'White')} vs ${headerName(h, 'Black')}` : 'Análisis libre';
  if (!g.moves.length) {
    el.innerHTML = '<div class="empty">Mueve las piezas en el tablero o importa una partida para analizarla.</div>';
    return;
  }
  const active = S.variation ? -1 : S.ply - 1;
  el.innerHTML = moveRows(g.moves, g.startFen, active, i => `data-ply="${i + 1}"`) +
    (h.Result && h.Result !== '*' ? `<div class="result-row">${h.Result}</div>` : '');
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
  const sides = {};
  if (S.mode === 'analysis') {
    const h = S.game.headers, st = S.review?.done ? computeStats() : null;
    sides.w = { name: headerName(h, 'White'), rating: h.WhiteElo, acc: st?.w.accuracy };
    sides.b = { name: headerName(h, 'Black'), rating: h.BlackElo, acc: st?.b.accuracy };
  } else {
    const p = S.play;
    const bot = p ? p.bot : S.setup.bot;
    const botTag = { name: `${bot.avatar} ${bot.name}`, rating: bot.elo === 'max' ? 'máx' : bot.elo };
    const you = { name: 'Tú' };
    const userWhite = (p ? p.color : 'white') === 'white';
    sides.w = userWhite ? you : botTag;
    sides.b = userWhite ? botTag : you;
  }
  const tag = (s, color) => `<span class="swatch ${color}"></span>${esc(s.name)}${s.rating && s.rating !== '?' ? ` <span class="rating">(${esc(s.rating)})</span>` : ''}${s.acc != null ? `<span class="acc">Precisión ${s.acc.toFixed(1)}</span>` : ''}`;
  const [top, bottom] = S.orientation === 'white' ? ['b', 'w'] : ['w', 'b'];
  $('tagTop').innerHTML = tag(sides[top], colorName(top));
  $('tagBottom').innerHTML = tag(sides[bottom], colorName(bottom));
}

// ---------------------------------------------------------------- Cargar partidas
function setGame(startFen, moves, headers = {}) {
  stopReview();
  S.game = { startFen, moves, headers };
  S.ply = 0;
  S.variation = null;
  S.review = null;
  S.live = {};
  refresh();
}

function loadPgnText(pgn) {
  const c = new Chess();
  c.loadPgn(pgn.trim());
  const hist = c.history({ verbose: true });
  setGame(hist.length ? hist[0].before : c.fen(), hist.map(toRecord), c.getHeaders());
}

function buildPgn() {
  const g = S.game;
  const c = new Chess(g.startFen);
  for (const [k, v] of Object.entries(g.headers)) if (v != null) c.setHeader(k, String(v));
  for (const m of g.moves) c.move(uciToObj(m.uci));
  return c.pgn();
}

// ---------------------------------------------------------------- Jugar contra bots
function eloLabel(elo) {
  return elo === 'max' ? 'Máximo' : elo;
}

function renderBotGrid() {
  $('botGrid').innerHTML = BOTS.map((b, i) => `
    <div class="bot ${S.setup.bot === b ? 'active' : ''}" data-bot="${i}">
      <div class="avatar">${b.avatar}</div><div class="name">${b.name}</div><div class="elo">${eloLabel(b.elo)}</div>
    </div>`).join('');
  document.querySelectorAll('#colorPick button').forEach(b => b.classList.toggle('active', b.dataset.color === S.setup.color));
}

function startGame() {
  const bot = S.setup.bot;
  let color = S.setup.color;
  if (color === 'random') color = Math.random() < 0.5 ? 'white' : 'black';
  S.play = {
    bot, color, chess: new Chess(), startFen: START_FEN, moves: [], ply: 0,
    over: false, result: null, resultText: '', thinking: false, hint: false,
    token: (S.play?.token || 0) + 1,
  };
  engine.newGame();
  S.orientation = color;
  S.live = {};
  refresh();
  if (color === 'black') botTurn();
}

function playUserMove(rec) {
  const p = S.play;
  p.chess.move(uciToObj(rec.uci));
  p.moves.push(rec);
  p.ply = p.moves.length;
  p.hint = false;
  if (!checkOver()) botTurn();
  else refresh();
}

async function botTurn() {
  const p = S.play;
  const token = p.token;
  p.thinking = true;
  refresh();
  const t0 = performance.now();
  let uci;
  try {
    uci = await engine.botMove(p.chess.fen(), p.bot.elo);
  } catch (err) {
    toast('Error del motor: ' + err.message);
    p.thinking = false;
    return refresh();
  }
  const wait = 450 - (performance.now() - t0); // pequeña pausa para que se vea natural
  if (wait > 0) await sleep(wait);
  if (S.play !== p || p.token !== token || !uci) return;
  const m = p.chess.move(uciToObj(uci));
  p.moves.push(toRecord(m));
  p.ply = p.moves.length;
  p.thinking = false;
  checkOver();
  refresh();
}

function checkOver() {
  const p = S.play, c = p.chess;
  if (!c.isGameOver()) return false;
  if (c.isCheckmate()) {
    const loser = c.turn();
    const userLost = colorName(loser) === p.color;
    p.result = loser === 'w' ? '0-1' : '1-0';
    p.resultText = userLost ? 'Perdiste por jaque mate' : '¡Ganaste por jaque mate! 🎉';
  } else {
    p.result = '1/2-1/2';
    p.resultText = gameOverText(c);
  }
  p.over = true;
  return true;
}

function undoMove() {
  const p = S.play;
  if (!p || !p.moves.length) return;
  p.token++;
  p.thinking = false;
  p.over = false;
  p.result = null;
  p.hint = false;
  const userColor = p.color[0];
  // Deshace hasta que vuelva a ser el turno del jugador
  do { p.chess.undo(); p.moves.pop(); } while (p.moves.length && p.chess.turn() !== userColor);
  p.ply = p.moves.length;
  if (p.chess.turn() !== userColor) botTurn();
  else refresh();
}

function resign() {
  const p = S.play;
  if (!p || p.over) return;
  p.token++;
  p.thinking = false;
  p.over = true;
  p.result = p.color === 'white' ? '0-1' : '1-0';
  p.resultText = 'Te rendiste';
  refresh();
}

function analyzePlayed() {
  const p = S.play;
  const botName = `${p.bot.name} (bot ${eloLabel(p.bot.elo)})`;
  const headers = {
    Event: 'Partida contra bot',
    White: p.color === 'white' ? 'Tú' : botName,
    Black: p.color === 'black' ? 'Tú' : botName,
    Result: p.result || '*',
  };
  switchMode('analysis');
  setGame(p.startFen, p.moves.slice(), headers);
  S.orientation = p.color;
  startReview();
}

function renderPlay() {
  const p = S.play;
  $('playSetup').classList.toggle('hidden', !!p);
  $('playGame').classList.toggle('hidden', !p);
  if (!p) return renderBotGrid();

  $('botCurrent').innerHTML = `<div class="avatar">${p.bot.avatar}</div>
    <div><div class="name">${p.bot.name} <span class="rating">(${eloLabel(p.bot.elo)})</span></div><div class="desc">${p.bot.desc}</div></div>`;

  const st = $('playStatus');
  const userTurn = p.chess.turn() === p.color[0];
  st.classList.toggle('thinking', p.thinking);
  st.textContent = p.over ? 'Partida terminada'
    : p.thinking ? `${p.bot.name} está pensando`
    : p.ply < p.moves.length ? 'Viendo jugadas anteriores — ve al final (⏭) para seguir'
    : userTurn ? `Tu turno (${p.color === 'white' ? 'blancas' : 'negras'})` : '';

  const list = $('playMoves');
  list.innerHTML = moveRows(p.moves, p.startFen, p.ply - 1, i => `data-pply="${i + 1}"`) || '<div class="empty">Haz tu primera jugada.</div>';
  scrollActive(list);

  $('btnHint').disabled = p.over || p.thinking || !userTurn || p.ply < p.moves.length;
  $('btnUndo').disabled = !p.moves.length;
  $('btnResign').disabled = p.over;
  $('playResult').classList.toggle('hidden', !p.over);
  $('resultText').textContent = p.resultText;
}

// ---------------------------------------------------------------- Render general
function refresh() {
  updateBoard();
  renderTags();
  if (S.mode === 'analysis') {
    renderMoveList();
    renderVariation();
    renderComment();
    renderGraph();
    renderSummary();
    renderProgress();
    $('btnReview').textContent = S.review?.done ? '↻ Revisar de nuevo' : '★ Revisar partida';
  } else {
    renderPlay();
  }
  scheduleLive();
  renderLive();
  renderEvalBar();
}

function switchMode(mode) {
  if (S.mode === mode) return;
  stopReview();
  engine.stop();
  S.mode = mode;
  S.live = {};
  document.querySelectorAll('.topbar .tabs button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  $('panelAnalysis').classList.toggle('hidden', mode !== 'analysis');
  $('panelPlay').classList.toggle('hidden', mode !== 'play');
  if (mode === 'play' && S.play) S.orientation = S.play.color;
  refresh();
}

// ---------------------------------------------------------------- Diálogo de importación
const importState = { src: 'chesscom' };

function storageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } }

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
      return `<div class="game-item ${res}" data-game="${i}">
        <div class="players">♔ ${esc(g.white.name)} <span class="r">(${g.white.rating ?? '?'})</span> vs ♚ ${esc(g.black.name)} <span class="r">(${g.black.rating ?? '?'})</span></div>
        <div class="res">${resText}</div>
        <div class="meta">${speeds[g.speed] || g.speed} · ${new Date(g.date).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}</div>
      </div>`;
    }).join('');
  } catch (err) {
    list.innerHTML = `<div class="loading">⚠ ${esc(err.message)}</div>`;
  }
}

function loadImported(i) {
  const g = importState.games[i];
  try {
    loadPgnText(g.pgn);
  } catch (err) {
    return toast('No se pudo leer la partida: ' + err.message);
  }
  const user = $('userInput').value.trim().toLowerCase();
  S.orientation = g.black.name.toLowerCase() === user ? 'black' : 'white';
  $('importDialog').close();
  startReview();
}

function loadPgnFromDialog(review) {
  const text = $('pgnInput').value.trim();
  if (!text) return;
  try {
    if (validateFen(text).ok) setGame(text, [], {});
    else loadPgnText(text);
  } catch (err) {
    return toast('PGN o FEN no válido');
  }
  $('importDialog').close();
  if (review && S.game.moves.length) startReview();
}

// ---------------------------------------------------------------- Eventos
document.querySelectorAll('.topbar .tabs button').forEach(b => b.addEventListener('click', () => switchMode(b.dataset.mode)));
$('btnFirst').onclick = () => navigate('first');
$('btnPrev').onclick = () => navigate('prev');
$('btnNext').onclick = () => navigate('next');
$('btnLast').onclick = () => navigate('last');
$('btnFlip').onclick = () => { S.orientation = S.orientation === 'white' ? 'black' : 'white'; refresh(); };

$('engineToggle').onchange = e => { S.engineOn = e.target.checked; S.live = {}; if (!S.engineOn) engine.stop(); refresh(); };
$('multipv').onchange = e => { S.multipv = +e.target.value; scheduleLive(); };
$('liveDepth').onchange = e => { S.liveDepth = e.target.value ? +e.target.value : null; scheduleLive(); };

$('pvLines').addEventListener('click', e => {
  const mv = e.target.closest('.mv');
  if (!mv) return;
  const line = S.live.lines[+mv.dataset.line];
  if (line) playLine(line.pv.slice(0, +mv.dataset.idx + 1));
});

$('btnReview').onclick = startReview;
$('btnNew').onclick = () => setGame(START_FEN, [], {});
$('btnImport').onclick = openImport;
$('btnCopyPgn').onclick = async () => {
  try { await navigator.clipboard.writeText(buildPgn()); toast('PGN copiado'); } catch { toast('No se pudo copiar'); }
};

$('moveList').addEventListener('click', e => {
  const m = e.target.closest('[data-ply]');
  if (m) gotoPly(+m.dataset.ply);
});
$('variation').addEventListener('click', e => {
  if (e.target.id === 'btnExitVar') { const base = S.variation.basePly; S.variation = null; S.ply = base; return refresh(); }
  const m = e.target.closest('[data-vply]');
  if (m) { S.variation.ply = +m.dataset.vply; refresh(); }
});
$('graph').addEventListener('click', e => {
  const n = S.game.moves.length;
  if (n) gotoPly(Math.round((e.offsetX / e.currentTarget.clientWidth) * n));
});

// Juego
$('botGrid').addEventListener('click', e => {
  const b = e.target.closest('[data-bot]');
  if (!b) return;
  S.setup.bot = BOTS[+b.dataset.bot];
  if (S.setup.bot.elo !== 'max') { $('eloSlider').value = S.setup.bot.elo; $('eloValue').textContent = S.setup.bot.elo; }
  renderBotGrid();
  renderTags();
});
$('eloSlider').oninput = e => {
  const elo = +e.target.value;
  $('eloValue').textContent = elo;
  S.setup.bot = { name: 'Bot', elo, avatar: '⚙️', desc: `Bot personalizado de ${elo} de Elo.` };
  renderBotGrid();
  renderTags();
};
$('colorPick').addEventListener('click', e => {
  const b = e.target.closest('[data-color]');
  if (b) { S.setup.color = b.dataset.color; renderBotGrid(); }
});
$('btnStart').onclick = startGame;
$('btnHint').onclick = () => { if (S.play) { S.play.hint = true; S.live = {}; refresh(); } };
$('btnUndo').onclick = undoMove;
$('btnResign').onclick = () => { if (confirm('¿Seguro que quieres rendirte?')) resign(); };
$('btnRematch').onclick = startGame;
$('btnChangeBot').onclick = () => { S.play = null; S.live = {}; engine.stop(); S.orientation = 'white'; refresh(); };
$('btnAnalyzeGame').onclick = analyzePlayed;
$('showEvalPlay').onchange = () => { S.live = {}; refresh(); };
$('playMoves').addEventListener('click', e => {
  const m = e.target.closest('[data-pply]');
  if (m && S.play) { S.play.ply = +m.dataset.pply; refresh(); }
});

// Importación
$('importTabs').addEventListener('click', e => { const b = e.target.closest('[data-src]'); if (b) selectImportTab(b.dataset.src); });
$('importClose').onclick = () => $('importDialog').close();
$('userForm').onsubmit = e => { e.preventDefault(); const u = $('userInput').value.trim(); if (u) searchGames(u); };
$('gameList').addEventListener('click', e => { const g = e.target.closest('[data-game]'); if (g) loadImported(+g.dataset.game); });
$('btnLoadPgn').onclick = () => loadPgnFromDialog(true);
$('btnLoadPgnOnly').onclick = () => loadPgnFromDialog(false);

// Teclado y rueda del ratón
document.addEventListener('keydown', e => {
  if (e.target.matches('input, textarea, select') || $('importDialog').open) return;
  const keys = { ArrowLeft: 'prev', ArrowRight: 'next', ArrowUp: 'first', ArrowDown: 'last' };
  if (keys[e.key]) { e.preventDefault(); navigate(keys[e.key]); }
  else if (e.key === 'f' || e.key === 'F') $('btnFlip').click();
});
document.querySelector('.board-wrap').addEventListener('wheel', e => {
  e.preventDefault();
  navigate(e.deltaY > 0 ? 'next' : 'prev');
}, { passive: false });
window.addEventListener('resize', () => renderGraph());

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
  if (ok) {
    const saved = storageGet('maxCpu');
    if (saved) { $('maxCpu').value = saved; engine.setMaxCpu(+saved); }
    S.live = {};
    scheduleLive();
  }
  renderStatus();
};
engine.onResources = r => { resources = r; renderStatus(); };
$('maxCpu').onchange = e => { storageSet('maxCpu', e.target.value); engine.setMaxCpu(+e.target.value); };

fetch('/data/openings.json').then(r => r.json()).then(b => {
  openingBook = b;
  if (S.review?.done) { recomputeReview(S.review); refresh(); }
}).catch(() => {});

fetch('/api/status').then(r => r.json()).then(s => {
  status = s;
  resources = s.resources;
  $('engineName').textContent = s.engine;
  if (s.version) $('appVersion').textContent = `v${s.version}`;
  $('eloSlider').max = s.eloMax;
  renderStatus();
}).catch(() => {});

refresh();
