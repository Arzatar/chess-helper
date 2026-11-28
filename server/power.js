// En Windows 11, los procesos en segundo plano sin ventana (como Stockfish) quedan confinados a los
// núcleos de eficiencia por la regulación de energía (EcoQoS), aunque la CPU esté libre. Un proceso
// auxiliar de PowerShell la desactiva para cada motor (sin permisos de administrador). La prioridad
// baja y el tope de CPU del monitor de recursos siguen protegiendo a los demás programas.
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// En la app instalada el script se extrae fuera del .asar (asarUnpack), porque PowerShell no puede leerlo ahí
const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'sin-regulacion.ps1')
  .replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
let helper = null;

function getHelper() {
  if (helper !== null || process.platform !== 'win32') return helper;
  try {
    // Sin PSModulePath heredado: si el servidor se lanzó desde PowerShell 7, sus módulos rompen el 5.1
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

/** Pide a Windows que no regule la velocidad de este proceso (no hace nada en otros sistemas). */
export function disableThrottling(pid) {
  const h = getHelper();
  if (h && pid) h.stdin.write(`${pid}\n`);
}

export function stopPowerHelper() {
  if (helper) helper.kill();
}
