// Renders build/icon.png (512×512) with Electron itself. Run: npx electron scripts/make-icon.mjs
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = 512;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 512 512">
  <defs>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/>
      <feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.27  0 0 0 0 0.16  0 0 0 0.10 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
    <linearGradient id="kraft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EFE6D3"/><stop offset="1" stop-color="#E2D6BC"/></linearGradient>
  </defs>
  <rect x="24" y="24" width="464" height="464" rx="96" fill="url(#kraft)"/>
  <rect x="24" y="24" width="464" height="464" rx="96" filter="url(#grain)"/>
  <rect x="24.5" y="24.5" width="463" height="463" rx="95.5" fill="none" stroke="#B9A47E" stroke-width="3"/>
  <line x1="150" y1="96" x2="150" y2="416" stroke="#A63429" stroke-opacity=".55" stroke-width="4"/>
  <text x="282" y="356" text-anchor="middle" font-family="Times New Roman, serif" font-style="italic" font-size="300" fill="#1F3A5F">M</text>
  <path d="M168 392 C 250 380, 330 398, 410 386" fill="none" stroke="#1F3A5F" stroke-width="7" stroke-linecap="round" opacity=".8"/>
  <g transform="translate(380 64) rotate(-6)">
    <rect x="0" y="0" width="76" height="76" rx="8" fill="#A63429"/>
    <rect x="7" y="7" width="62" height="62" rx="4" fill="none" stroke="#F6E9DF" stroke-width="3"/>
    <text x="38" y="54" text-anchor="middle" font-family="Yu Mincho, serif" font-size="44" font-weight="700" fill="#F6E9DF">页</text>
  </g>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: S, height: S, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
    `<html><body style="margin:0;background:transparent">${svg}</body></html>`));
  await new Promise(r => setTimeout(r, 300));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: S, height: S });
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), image.resize({ width: S, height: S }).toPNG());
  fs.writeFileSync(path.join(root, 'build', 'icon.svg'), svg);
  console.log('build/icon.png');
  app.quit();
});
