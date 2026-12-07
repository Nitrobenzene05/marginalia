// Run: npx electron scripts/make-dmg-bg.mjs
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const width = 660;
const height = 420;

function fontData(filename) {
  return 'data:font/woff2;base64,' + fs.readFileSync(path.join(root, 'public', 'fonts', filename)).toString('base64');
}

function backgroundSvg(scale) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 660 420">
  <style>
    @font-face { font-family: "Exo 2"; src: url("${fontData('exo2-latin-var.woff2')}") format("woff2"); font-weight: 100 900; }
    @font-face { font-family: Kazesawa; src: url("${fontData('kazesawa-regular.woff2')}") format("woff2"); }
  </style>
  <defs>
    <linearGradient id="paper" x2="0%" y2="100%">
      <stop stop-color="#F7F3EA"/>
      <stop offset="1" stop-color="#EFE8DA"/>
    </linearGradient>
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7"/>
      <feColorMatrix type="saturate" values="0"/>
    </filter>
  </defs>
  <rect width="660" height="420" fill="url(#paper)"/>
  <rect width="660" height="420" filter="url(#grain)" opacity=".035"/>
  <path d="M40 0V420" fill="none" stroke="#A63429" stroke-opacity=".28"/>
  <text x="64" y="44" fill="#1F3A5F" font-family="Exo 2, sans-serif" font-size="11" font-weight="600" letter-spacing=".24em">MARGINALIA</text>
  <path d="M64 56H224" stroke="#1F3A5F" stroke-opacity=".18"/>
  <g fill="none" stroke="#2E654B" opacity=".08">
    <path d="M508 92Q555 22 620 56 M532 96Q573 52 636 80"/>
    <path d="M520 77L550 55L584 67L612 48"/>
    <circle cx="520" cy="77" r="2"/><circle cx="550" cy="55" r="2"/>
    <circle cx="584" cy="67" r="2"/><circle cx="612" cy="48" r="2"/>
  </g>
  <g fill="none" stroke="#2E654B" stroke-linecap="round" stroke-linejoin="round">
    <path d="M264 200C302 168 354 168 396 200 M385 198L396 200L391 190" stroke-width="1.5" opacity=".65"/>
    <rect x="412" y="132" width="136" height="136" rx="26" stroke-dasharray="4 4" opacity=".22"/>
  </g>
  <text x="330" y="352" fill="#5B5767" font-family="Kazesawa, PingFang SC, Hiragino Sans, Microsoft YaHei UI, sans-serif" font-size="12" text-anchor="middle" xml:space="preserve"><tspan xml:lang="zh-CN">拖入「应用程序」完成安装</tspan>  ·  <tspan xml:lang="ja">アプリケーションへドラッグ</tspan></text>
</svg>`;
}

async function renderBackground(scale, filename) {
  const size = { width: width * scale, height: height * scale };
  const win = new BrowserWindow({
    ...size,
    show: false,
    frame: false,
    useContentSize: true,
    webPreferences: { offscreen: true }
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
    `<!doctype html><meta charset="utf-8"><body style="margin:0">${backgroundSvg(scale)}</body>`));
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  const image = await win.webContents.capturePage({ x: 0, y: 0, ...size });
  fs.writeFileSync(path.join(root, 'build', filename), image.resize(size).toPNG());
  console.log('build/' + filename);
}

app.whenReady().then(async () => {
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  await renderBackground(1, 'dmg-bg.png');
  await renderBackground(2, 'dmg-bg@2x.png');
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
