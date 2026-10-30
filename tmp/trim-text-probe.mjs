import { chromium } from './trim-style-collector/node_modules/playwright/index.mjs';
import fs from 'node:fs/promises';
const out = new URL('./trim-text-reference/', import.meta.url);
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
  const sheets = new Map();
  const tasks = [];
  page.on('response', response => {
    if (response.request().resourceType() === 'stylesheet') tasks.push(response.text().then(css => sheets.set(response.url(), css)).catch(() => {}));
  });
  const response = await page.goto('https://www.trimcenter.ru/', { waitUntil: 'domcontentloaded', timeout: 25000 });
  if (!response?.ok()) throw new Error(`HTTP ${response?.status()}`);
  await page.evaluate(() => document.fonts.ready);
  const styles = await page.evaluate(() => {
    const selectors = ['body', 'h1', 'h2', 'h3', 'p', 'header', 'header a', 'nav a', 'button', 'input', 'footer', 'footer a'];
    return { url: location.href, title: document.title, elements: Object.fromEntries(selectors.map(selector => [selector,
      [...document.querySelectorAll(selector)].filter(el => el.getClientRects().length).slice(0, 8).map(el => {
        const s = getComputedStyle(el);
        return { text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 120), classes: el.className, color: s.color, background: s.backgroundColor, font: s.fontFamily, size: s.fontSize, weight: s.fontWeight };
      })])), css: [...document.querySelectorAll('link[rel="stylesheet"]')].map(el => el.href) };
  });
  await Promise.allSettled(tasks);
  await fs.writeFile(new URL('computed.json', out), JSON.stringify(styles, null, 2));
  await fs.writeFile(new URL('page.html', out), await page.content());
  let index = 0;
  for (const [url, css] of sheets) await fs.writeFile(new URL(`source-${++index}.css`, out), `/* ${url} */\n${css}`);
  await page.screenshot({ path: new URL('homepage.png', out).pathname.replace(/^\/(.:)/, '$1'), fullPage: false });
  console.log(JSON.stringify({ title: styles.title, sheets: sheets.size, elements: styles.elements }));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally { await browser.close(); }
