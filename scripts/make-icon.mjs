// Renders the Windows and macOS icons with Electron itself. Run: npx electron scripts/make-icon.mjs
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function iconSvg({ size, viewBox, radius, borderInset = 0.5, shadow }) {
  const borderStart = 24 + borderInset;
  const borderSize = 464 - 2 * borderInset;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}">
  <defs>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/>
      <feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.27  0 0 0 0 0.16  0 0 0 0.10 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
    <linearGradient id="kraft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EFE6D3"/><stop offset="1" stop-color="#E2D6BC"/></linearGradient>
${shadow ? shadow + "\n" : ""}  </defs>
  <rect x="24" y="24" width="464" height="464" rx="${radius}" fill="url(#kraft)"${shadow ? ' filter="url(#shadow)"' : ''}/>
  <rect x="24" y="24" width="464" height="464" rx="${radius}" filter="url(#grain)"/>
  <rect x="${borderStart}" y="${borderStart}" width="${borderSize}" height="${borderSize}" rx="${radius - borderInset}" fill="none" stroke="#B9A47E" stroke-width="3"/>
  <line x1="150" y1="96" x2="150" y2="416" stroke="#A63429" stroke-opacity=".55" stroke-width="4"/>
  <text x="282" y="356" text-anchor="middle" font-family="Times New Roman, serif" font-style="italic" font-size="300" fill="#1F3A5F">M</text>
  <path d="M168 392 C 250 380, 330 398, 410 386" fill="none" stroke="#1F3A5F" stroke-width="7" stroke-linecap="round" opacity=".8"/>
  <g transform="translate(380 64) rotate(-6)">
    <rect x="0" y="0" width="76" height="76" rx="8" fill="#A63429"/>
    <rect x="7" y="7" width="62" height="62" rx="4" fill="none" stroke="#F6E9DF" stroke-width="3"/>
    <text x="38" y="54" text-anchor="middle" font-family="Yu Mincho, serif" font-size="44" font-weight="700" fill="#F6E9DF">页</text>
  </g>
</svg>`;
}

async function renderIcon(svg, size) {
  const win = new BrowserWindow({ width: size, height: size, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
    `<html><body style="margin:0;background:transparent">${svg}</body></html>`));
  await new Promise(r => setTimeout(r, 300));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  return image.resize({ width: size, height: size }).toPNG();
}

app.whenReady().then(async () => {
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });

  const svg = iconSvg({ size: 512, viewBox: '0 0 512 512', radius: 96 });
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), await renderIcon(svg, 512));
  fs.writeFileSync(path.join(root, 'build', 'icon.svg'), svg);
  console.log('build/icon.png');
  // The original paper starts at (24, 24) and spans 464 units.
  const scale = 824 / 464;
  const start = 24 - 100 / scale;
  const span = 1024 / scale;
  const macSvg = iconSvg({
    size: 1024,
    viewBox: `${start} ${start} ${span} ${span}`,
    radius: 185 / scale,
    borderInset: 1.5,
    shadow: `    <filter id="shadow" x="-15%" y="-15%" width="130%" height="140%">
      <feDropShadow dx="0" dy="11" stdDeviation="12" flood-color="#000000" flood-opacity=".21"/>
    </filter>`
  });
  fs.writeFileSync(path.join(root, 'build', 'icon-mac.png'), await renderIcon(macSvg, 1024));
  console.log('build/icon-mac.png');
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
