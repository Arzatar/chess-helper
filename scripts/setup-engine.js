// Downloads the latest official Stockfish release (GitHub) to ./engine/stockfish.exe
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const engineDir = join(root, 'engine');
const target = join(engineDir, 'stockfish.exe');
const force = process.argv.includes('--force');

// Direct links to the latest release (they do not use the GitHub API, which rate-limits requests).
// In order of preference: the "universal" binary detects the CPU at run time.
const BASE = 'https://github.com/official-stockfish/Stockfish/releases/latest/download/';
const PREFERRED = [
  'stockfish-windows-x86-64-universal.zip',
  'stockfish-windows-x86-64-avx2.zip',
  'stockfish-windows-x86-64.zip',
];
const RETRIES = 3;

if (existsSync(target) && !force) {
  console.log('Stockfish is already installed at', target, '(use --force to reinstall)');
  process.exit(0);
}

const mb = n => (n / 1024 / 1024).toFixed(1);

// Downloads showing percentage, MB and speed. In a console it updates a single line;
// if the output goes to a file or pipe (a log), it writes one line every ~10%.
async function download(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': 'chess-helper' } });
  if (!res.ok) throw Object.assign(new Error(`the server answered ${res.status}`), { status: res.status });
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
  if (total && got !== total) throw new Error(`incomplete download (${mb(got)} of ${mb(total)} MB)`);
}

const tmpDir = join(engineDir, 'tmp');
rmSync(tmpDir, { recursive: true, force: true });
mkdirSync(tmpDir, { recursive: true });

let zipPath = null;
for (const name of PREFERRED) {
  const dest = join(tmpDir, name);
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      console.log(`Downloading Stockfish (${name})${attempt > 1 ? `, attempt ${attempt} of ${RETRIES}` : ''}...`);
      await download(BASE + name, dest);
      zipPath = dest;
      break;
    } catch (err) {
      if (err.status === 404) break; // that binary does not exist in this release: try the next one
      console.error(`The download failed: ${err.message}`);
      if (attempt < RETRIES) await new Promise(r => setTimeout(r, 3000));
    }
  }
  if (zipPath) break;
}
if (!zipPath) {
  console.error('Could not download Stockfish. Check your internet connection and try again.');
  process.exit(1);
}

// tar.exe comes with Windows 10+ and can extract .zip files (full path so Git Bash's tar is not used)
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
if (!exe) throw new Error('No .exe found inside the zip');
rmSync(target, { force: true });
renameSync(exe, target);
// Stockfish is GPL-3.0: its license ships next to the executable (also inside the installer)
const license = findFile(tmpDir, /^copying/i);
if (license) renameSync(license, join(engineDir, 'LICENSE-Stockfish.txt'));
rmSync(tmpDir, { recursive: true, force: true });
console.log('Stockfish installed at', target);
