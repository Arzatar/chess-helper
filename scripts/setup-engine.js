// Descarga la última versión oficial de Stockfish (GitHub) en ./engine/stockfish.exe
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const engineDir = join(root, 'engine');
const target = join(engineDir, 'stockfish.exe');
const force = process.argv.includes('--force');

// Enlaces directos a la última versión (no usan la API de GitHub, que limita las consultas).
// Orden de preferencia: el binario "universal" detecta la CPU en tiempo de ejecución.
const BASE = 'https://github.com/official-stockfish/Stockfish/releases/latest/download/';
const PREFERRED = [
  'stockfish-windows-x86-64-universal.zip',
  'stockfish-windows-x86-64-avx2.zip',
  'stockfish-windows-x86-64.zip',
];
const RETRIES = 3;

if (existsSync(target) && !force) {
  console.log('Stockfish ya está instalado en', target, '(usa --force para reinstalar)');
  process.exit(0);
}

const mb = n => (n / 1024 / 1024).toFixed(1);

// Descarga mostrando porcentaje, MB y velocidad. En una consola actualiza una sola línea;
// si la salida va a un archivo o tubería (registro), escribe una línea cada ~10%.
async function download(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': 'chess-helper' } });
  if (!res.ok) throw Object.assign(new Error(`el servidor respondió ${res.status}`), { status: res.status });
  const total = +res.headers.get('content-length') || 0;
  const out = createWriteStream(dest);
  const tty = process.stdout.isTTY;
  const start = Date.now();
  let got = 0, lastPrint = 0, lastStep = -1;
  const report = (final = false) => {
    const secs = Math.max(0.001, (Date.now() - start) / 1000);
    const speed = Math.round(got / 1024 / secs);
    const pct = total ? Math.floor((got / total) * 100) : 0;
    const text = total
      ? `  ${String(pct).padStart(3)}%  ${mb(got)} / ${mb(total)} MB  ·  ${speed} KB/s`
      : `  ${mb(got)} MB  ·  ${speed} KB/s`;
    if (tty) process.stdout.write(`\r${text.padEnd(50)}${final ? '\n' : ''}`);
    else if (final || Math.floor(pct / 10) > lastStep) { lastStep = Math.floor(pct / 10); console.log(text); }
  };
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
    if (Date.now() - lastPrint > 300) { lastPrint = Date.now(); report(); }
  }
  await new Promise((resolve, reject) => out.end(err => (err ? reject(err) : resolve())));
  report(true);
  if (total && got !== total) throw new Error(`descarga incompleta (${mb(got)} de ${mb(total)} MB)`);
}

const tmpDir = join(engineDir, 'tmp');
rmSync(tmpDir, { recursive: true, force: true });
mkdirSync(tmpDir, { recursive: true });

let zipPath = null;
for (const name of PREFERRED) {
  const dest = join(tmpDir, name);
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      console.log(`Descargando Stockfish (${name})${attempt > 1 ? `, intento ${attempt} de ${RETRIES}` : ''}...`);
      await download(BASE + name, dest);
      zipPath = dest;
      break;
    } catch (err) {
      if (err.status === 404) break; // ese binario no existe en esta versión: probar el siguiente
      console.error(`La descarga falló: ${err.message}`);
      if (attempt < RETRIES) await new Promise(r => setTimeout(r, 3000));
    }
  }
  if (zipPath) break;
}
if (!zipPath) {
  console.error('No se pudo descargar Stockfish. Revisa tu conexión a internet e inténtalo de nuevo.');
  process.exit(1);
}

// tar.exe viene incluido en Windows 10+ y sabe extraer .zip (ruta completa para no usar el de Git Bash)
const winTar = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
execFileSync(existsSync(winTar) ? winTar : 'tar', ['-xf', zipPath, '-C', tmpDir]);

function findFile(dir, pattern) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      const found = findFile(p, pattern);
      if (found) return found;
    } else if (pattern.test(name)) {
      return p;
    }
  }
  return null;
}
const exe = findFile(tmpDir, /^stockfish.*\.exe$/i);
if (!exe) throw new Error('No se encontró el .exe dentro del zip');
rmSync(target, { force: true });
renameSync(exe, target);
// Stockfish es GPL-3.0: su licencia viaja junto al ejecutable (también dentro del instalador)
const license = findFile(tmpDir, /^copying/i);
if (license) renameSync(license, join(engineDir, 'LICENSE-Stockfish.txt'));
rmSync(tmpDir, { recursive: true, force: true });
console.log('Stockfish instalado en', target);
