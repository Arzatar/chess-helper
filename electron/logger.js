// Registro en archivo para la app de escritorio: no hay consola visible, así que todo lo que el
// servidor y la app imprimen (console.log/error) también queda en
// %APPDATA%\Chess Helper\logs\chess-helper.log. La sesión anterior se conserva como .old.log.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';

let file = null;

export function initLog(userDataDir) {
  const dir = join(userDataDir, 'logs');
  try {
    mkdirSync(dir, { recursive: true });
    file = join(dir, 'chess-helper.log');
    if (existsSync(file) && statSync(file).size > 0) renameSync(file, join(dir, 'chess-helper.old.log'));
    writeFileSync(file, `--- sesión iniciada ${new Date().toISOString()} ---\n`);
  } catch {
    file = null; // registrar nunca debe impedir que la app funcione
  }
  for (const level of ['log', 'warn', 'error']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      log(level === 'log' ? '' : `[${level}]`, format(...args));
    };
  }
  return dir;
}

export function log(...parts) {
  if (!file) return;
  try {
    appendFileSync(file, `[${new Date().toISOString()}] ${parts.filter(Boolean).join(' ')}\n`);
  } catch { /* ídem */ }
}
