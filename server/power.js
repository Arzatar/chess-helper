// On Windows 11, background processes without a window (like Stockfish) are confined to the
// efficiency cores by power throttling (EcoQoS), even when the CPU is free. A helper PowerShell
// process turns it off for each engine (no administrator rights needed). The low priority and the
// resource governor's CPU cap keep protecting the other programs.
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// In the installed app the script is unpacked outside the .asar (asarUnpack), because PowerShell cannot read it there
const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'no-throttling.ps1')
  .replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
let helper = null;

function getHelper() {
  if (helper !== null || process.platform !== 'win32') return helper;
  try {
    // Without the inherited PSModulePath: if the server was started from PowerShell 7, its modules break 5.1
    const env = { ...process.env };
    delete env.PSModulePath;
    helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Stdin'],
      { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, env });
    helper.on('error', () => { helper = false; });
    helper.on('exit', () => { helper = false; });
    helper.stdin.on('error', () => {});
  } catch {
    helper = false;
  }
  return helper;
}

/** Asks Windows not to throttle this process's speed (does nothing on other systems). */
export function disableThrottling(pid) {
  const h = getHelper();
  if (h && pid) h.stdin.write(`${pid}\n`);
}

export function stopPowerHelper() {
  if (helper) helper.kill();
}
