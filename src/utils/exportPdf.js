// PDF из HTML/SVG через локальный сервер: текст и диаграммы остаются векторными.
// Копия в iframe не меняет масштаб и состояние рабочего экрана.
// Исходные растровые изображения (например, PNG-карты) остаются растровыми.
const EDITOR_UI = '.slide__slot, .slide__map-toggle, .direction-menu, .sheet__hit';
const TIMEOUT = 15000;

const dataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsDataURL(blob);
});

// Сервер не загружает ресурсы по URL: передаём картинки вместе с документом.
// SVG остаётся SVG, в canvas ничего не рисуется.
const inlineImages = async (root) => {
  const cache = new Map();
  await Promise.all(Array.from(root.querySelectorAll('img, svg image')).map(async (image) => {
    const isHtml = image.tagName === 'IMG';
    const source = isHtml ? image.src : (image.getAttribute('href') || image.getAttribute('xlink:href'));
    if (!source || source.startsWith('data:')) return;
    const url = new URL(source, document.baseURI);
    if (url.origin !== window.location.origin) throw new Error('PDF image must belong to this site');
    if (!cache.has(url.href)) cache.set(url.href, (async () => {
      const response = await fetch(url.href);
      if (!response.ok) throw new Error('Could not load an image for PDF');
      return dataUrl(await response.blob());
    })());
    const embedded = await cache.get(url.href);
    if (isHtml) {
      image.removeAttribute('srcset');
      image.src = embedded;
    } else {
      image.removeAttribute('xlink:href');
      image.setAttribute('href', embedded);
    }
  }));
};

const downloadPdf = async (html, width, height, fileName) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const response = await fetch(`${process.env.PUBLIC_URL || ''}/__export-pdf`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html, width, height }), signal: controller.signal,
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || 'Сервер PDF недоступен. Перезапустите приложение через npm start.');
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } finally { clearTimeout(timer); }
};

const withTimeout = async (task, message, timeout = TIMEOUT) => {
  let timer;
  try {
    return await Promise.race([
      task,
      new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(message)), timeout); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const imagesReady = (nodes) => withTimeout(Promise.all(nodes.flatMap((node) => (
  Array.from(node.querySelectorAll('img')).map(async (image) => {
    // decode также ждёт уже начатую загрузку и сообщает о битой картинке.
    await image.decode();
  })
))), 'Images did not finish loading for PDF');

// nodes — готовые страницы; width × height — натуральный размер в px.
// Сервер возвращает готовый файл, окно печати не открывается.
export const pagesToPdf = async (nodes, width, height, fileName) => {
  if (!nodes.length || !Number.isFinite(width) || !Number.isFinite(height)
    || width <= 0 || height <= 0) throw new Error('No pages to print');

  const frame = document.createElement('iframe');
  frame.title = fileName;
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // Не display:none: браузеру нужно рассчитать текст и SVG перед печатью.
  Object.assign(frame.style, {
    position: 'fixed', left: '-100000px', top: '0',
    width: `${width}px`, height: `${height}px`, border: '0',
  });
  document.body.appendChild(frame);
  const printTitle = fileName.replace(/\.pdf$/i, '');

  try {
    const target = frame.contentDocument;
    target.open();
    target.write('<!doctype html><html><head></head><body></body></html>');
    target.close();
    target.documentElement.lang = document.documentElement.lang;
    target.title = printTitle;
    const base = target.createElement('base');
    base.href = document.baseURI;
    target.head.appendChild(base);

    // CSSOM одинаково работает со style в dev и с link в сборке.
    // Встраиваем правила, чтобы серверу не требовался доступ к сайту.
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach((source) => {
      const copy = target.createElement('style');
      copy.textContent = source.sheet
        ? Array.from(source.sheet.cssRules).map((rule) => rule.cssText).join('\n')
        : source.textContent;
      if (source.media) copy.media = source.media;
      target.head.appendChild(copy);
    });
    const style = target.createElement('style');
    style.textContent = `
      @page { size: ${width * 0.75}pt ${height * 0.75}pt; margin: 0; }
      html, body { margin: 0 !important; padding: 0 !important;
        width: ${width}px; background: #fff; scrollbar-gutter: auto; }
      *, *::before, *::after { -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important; animation: none !important;
        transition: none !important; }
      .pdf-page { position: relative; width: ${width}px; height: ${height}px;
        overflow: hidden; break-inside: avoid; break-after: page; }
      .pdf-page:last-child { break-after: auto; }
      .pdf-page > * { position: relative !important; transform: none !important;
        left: 0 !important; top: 0 !important; margin: 0 !important;
        width: ${width}px !important; height: ${height}px !important; }
    `;
    target.head.appendChild(style);
    nodes.forEach((node) => {
      const page = target.createElement('div');
      page.className = 'pdf-page';
      const copy = target.importNode(node, true);
      copy.querySelectorAll(`${EDITOR_UI}, script, iframe, object, embed`).forEach((item) => item.remove());
      page.appendChild(copy);
      target.body.appendChild(page);
    });

    await withTimeout(inlineImages(target.body), 'Images did not finish loading for PDF');
    // Запускаем расчёт макета, чтобы fonts.ready учитывал шрифты копии.
    target.body.getBoundingClientRect();
    await withTimeout(target.fonts?.ready || Promise.resolve(), 'Fonts did not finish loading for PDF');
    await imagesReady([target.body]);
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });

    base.remove();
    await downloadPdf(`<!doctype html>${target.documentElement.outerHTML}`, width, height, fileName);
  } finally {
    frame.remove();
  }
};

// Дождаться, пока страницы нарисованы и картинки (карты) загружены.
export const pagesReady = async (selector, count, timeout = 15000) => {
  const start = Date.now();
  let nodes = [];
  while (Date.now() - start < timeout) {
    nodes = Array.from(document.querySelectorAll(selector));
    if (nodes.length >= count) break;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
  if (nodes.length < count) throw new Error('Pages did not finish loading for PDF');
  await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
  await withTimeout(document.fonts?.ready || Promise.resolve(), 'Fonts did not finish loading for PDF');
  await imagesReady(nodes);
  return nodes;
};
