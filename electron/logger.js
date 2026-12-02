// File log for the desktop app: there is no visible console, so everything the server and the app
// print (console.log/error) also goes to %APPDATA%\Chess Helper\logs\chess-helper.log.
// The previous session is kept as .old.log.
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
    writeFileSync(file, `--- session started ${new Date().toISOString()} ---\n`);
  } catch {
    file = null; // logging must never stop the app from working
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
  } catch { /* same */ }
}
