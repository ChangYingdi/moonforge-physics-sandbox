// 月球工坊截图脚本：用 Playwright 自带 Chromium 真实渲染游戏并截图。
// 用法：node tools/shots.mjs   （需先 node serve.ts 8127，或本脚本自带静态服务器）
// 产物：screenshots/shot-01.png … shot-04.png（每张 ≤ 256 KiB，超了自动转 JPEG）
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const gameDir = join(root, 'game');
const shotDir = join(root, 'screenshots');
mkdirSync(shotDir, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
  const file = join(gameDir, p);
  if (!file.startsWith(gameDir) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu'] });
const errors = [];
for (let n = 1; n <= 4; n++) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`shot ${n}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`shot ${n} pageerror: ${e.message}`));
  await page.goto(`http://localhost:${port}/index.html?shot=${n}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 15000 });
  await page.waitForTimeout(400); // 让粒子 / 横幅落定
  const pngPath = join(shotDir, `shot-0${n}.png`);
  await page.screenshot({ path: pngPath });
  // 256 KiB 上限：超了转 JPEG（画质 82）
  if (statSync(pngPath).size > 262144) {
    const jpgPath = join(shotDir, `shot-0${n}.jpg`);
    await page.screenshot({ path: jpgPath, type: 'jpeg', quality: 82 });
    const { unlinkSync } = await import('node:fs');
    unlinkSync(pngPath);
    console.log(`shot ${n}: PNG ${statSync(jpgPath).size} bytes -> saved as JPG (over 256 KiB as PNG)`);
  } else {
    console.log(`shot ${n}: ${pngPath} ${statSync(pngPath).size} bytes`);
  }
  await page.close();
}
await browser.close();
server.close();
if (errors.length) { console.error('CONSOLE ERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('all 4 shots done, no console errors');
