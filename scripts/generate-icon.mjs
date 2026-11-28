// Genera assets/icon.png (512×512): el caballo ♞ en verde sobre un cuadrado oscuro redondeado.
// Usa el propio Electron para dibujar el símbolo con una fuente del sistema.
// Uso: npx electron scripts/generate-icon.mjs
import { app, BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'icon.png');
const SIZE = 512;
const html = `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:${SIZE}px;height:${SIZE}px;box-sizing:border-box;border-radius:112px;border:16px solid #7fb04c;
  background:linear-gradient(150deg,#34312c,#161512);display:flex;align-items:center;justify-content:center">
  <span style="font-family:'Segoe UI Symbol','DejaVu Sans',sans-serif;font-size:360px;line-height:1;color:#94c560;
    margin-top:-24px;text-shadow:0 8px 18px rgba(0,0,0,.55)">&#9822;</span>
</div></body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: SIZE, height: SIZE, show: false, frame: false, transparent: true,
    backgroundColor: '#00000000', webPreferences: { offscreen: true },
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise(r => setTimeout(r, 500));
  const image = await win.webContents.capturePage();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, image.resize({ width: SIZE, height: SIZE }).toPNG());
  console.log('icono guardado en', out);
  app.quit();
});
