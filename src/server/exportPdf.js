/* eslint-env node */
// Локальный PDF-экспорт для npm start. Получает самодостаточный HTML/SVG,
// печатает в отдельном headless-браузере и закрывает его после запроса.
const fs = require('fs');
const path = require('path');

const ROUTE = '/__export-pdf';
const LIMIT = 20 * 1024 * 1024;
const POLICY = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'";

const findBrowser = () => {
  const candidates = [
    process.env.PDF_BROWSER_PATH,
    ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).flatMap((base) => [
        path.join(base, 'Google/Chrome/Application/chrome.exe'),
        path.join(base, 'Microsoft/Edge/Application/msedge.exe'),
      ]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const executable = candidates.find((file) => fs.existsSync(file));
  if (!executable) throw new Error('Не найден Chrome или Edge. Установите браузер или задайте PDF_BROWSER_PATH.');
  return executable;
};

const validPayload = (data) => Boolean(data && typeof data.html === 'string'
  && data.html.length > 0 && data.html.length <= LIMIT
  && Number.isFinite(data.width) && data.width >= 100 && data.width <= 5000
  && Number.isFinite(data.height) && data.height >= 100 && data.height <= 5000);

const renderPdf = async ({ html, width, height }) => {
  // Lazy require: обычный запуск сайта не запускает Chrome и не грузит Puppeteer.
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: findBrowser(), headless: true, pipe: true, timeout: 20000,
  });
  let timer;
  try {
    const render = async () => {
      const page = await browser.newPage();
      await page.setViewport({ width: Math.ceil(width), height: Math.ceil(height) });
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      // Экспорт не открывает сайты, файлы компьютера или внутренние адреса.
      // Все картинки/стили уже встроены клиентом; действия JS отключены.
      page.on('request', (request) => {
        const allowed = request.url().startsWith('data:');
        (allowed ? request.continue() : request.abort()).catch(() => {});
      });
      const policy = `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`;
      await page.setContent(html.replace(/<head>/i, `<head>${policy}`), { waitUntil: 'load', timeout: 15000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(Array.from(document.images).map((image) => image.decode()));
      });
      return Buffer.from(await page.pdf({
        width: `${width}px`, height: `${height}px`, preferCSSPageSize: true,
        printBackground: true, displayHeaderFooter: false,
        margin: { top: 0, right: 0, bottom: 0, left: 0 }, timeout: 30000,
      }));
    };
    return await Promise.race([
      render(),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Превышено время сборки PDF. Попробуйте ещё раз.')), 60000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await browser.close();
  }
};

const ownPage = (request) => {
  const address = request.socket.remoteAddress;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)) return false;
  try {
    if (request.headers.origin && new URL(request.headers.origin).host !== request.headers.host) return false;
  } catch (error) { return false; }
  const site = request.headers['sec-fetch-site'];
  return (!site || site === 'same-origin')
    && /^application\/json\b/i.test(request.headers['content-type'] || '');
};

const readPayload = (request) => new Promise((resolve, reject) => {
  let size = 0;
  const chunks = [];
  request.on('data', (chunk) => {
    size += chunk.length;
    if (size > LIMIT) {
      chunks.length = 0;
      reject(Object.assign(new Error('PDF слишком большой для экспорта.'), { status: 413 }));
    } else chunks.push(chunk);
  });
  request.on('error', reject);
  request.on('aborted', () => reject(new Error('Запрос прерван.')));
  request.on('end', () => {
    if (size > LIMIT) return;
    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
    catch (error) { reject(Object.assign(new Error('Некорректные данные PDF.'), { status: 400 })); }
  });
});

const installPdf = (app, render = renderPdf) => {
  let active = 0;
  app.post(ROUTE, async (request, response) => {
    if (!ownPage(request)) { request.resume(); response.status(403).end(); return; }
    if (active >= 2) { request.resume(); response.status(429).json({ error: 'Экспорт занят. Попробуйте через несколько секунд.' }); return; }
    active += 1;
    try {
      const data = await readPayload(request);
      if (!validPayload(data)) { response.status(400).json({ error: 'Некорректный размер или содержимое PDF.' }); return; }
      const pdf = await render(data);
      response.set('Content-Type', 'application/pdf');
      response.set('Content-Disposition', 'attachment; filename="brief.pdf"');
      response.set('Cache-Control', 'no-store');
      response.send(pdf);
    } catch (error) {
      if (!response.destroyed) response.status(error.status || 500).json({ error: error.message });
    } finally { active -= 1; }
  });
};

module.exports = { installPdf, renderPdf, findBrowser, validPayload, ROUTE };
