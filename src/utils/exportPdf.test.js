import { pagesReady, pagesToPdf } from './exportPdf';

const originalFetch = global.fetch;
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
let download;

beforeEach(() => {
  document.title = 'Dashboard';
  document.body.innerHTML = '';
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => setTimeout(callback, 0));
  jest.spyOn(window, 'print').mockImplementation(() => { throw new Error('Print dialog must not open'); });
  download = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  URL.createObjectURL = jest.fn(() => 'blob:pdf');
  URL.revokeObjectURL = jest.fn();
  global.fetch = jest.fn(async () => ({
    ok: true, headers: { get: () => 'application/pdf' }, blob: async () => new Blob(['%PDF-1.7']),
  }));
});

afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = originalFetch;
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
  document.body.innerHTML = '';
});

const sentDocument = () => new DOMParser().parseFromString(
  JSON.parse(global.fetch.mock.calls[0][1].body).html, 'text/html'
);

test('downloads live text and SVG without printing or changing the screen', async () => {
  document.body.innerHTML = '<div class="slide__page" style="transform:scale(0.5)"><div style="transform:scale(0.62)"><span>Намибия — Éducation</span><svg viewBox="0 0 100 50"><path d="M0 0 L100 50"/><text>97%</text></svg></div><button class="slide__slot">Change chart</button><div class="direction-menu">Search</div><button class="sheet__hit">Edit</button></div>';
  const source = document.querySelector('.slide__page');
  const original = source.outerHTML;
  await pagesToPdf([source], 1280, 720, 'Намибия.pdf');
  const copy = sentDocument();
  expect(copy.querySelectorAll('svg path')).toHaveLength(1);
  expect(copy.querySelector('svg text').textContent).toBe('97%');
  expect(copy.querySelector('span').textContent).toBe('Намибия — Éducation');
  expect(copy.querySelector('span').parentElement.style.transform).toBe('scale(0.62)');
  expect(copy.querySelector('canvas, img, button, .direction-menu, base, script')).toBeNull();
  expect(copy.querySelector('style').textContent).toContain('size: 960pt 540pt');
  expect(copy.querySelector('style').textContent).toContain('transform: none !important');
  expect(source.outerHTML).toBe(original);
  expect(document.title).toBe('Dashboard');
  expect(document.querySelector('iframe')).toBeNull();
  expect(window.print).not.toHaveBeenCalled();
  expect(download).toHaveBeenCalledTimes(1);
  expect(download.mock.instances[0].download).toBe('Намибия.pdf');
  expect(global.fetch.mock.calls[0][0]).toBe('/__export-pdf');
});

test('keeps dashboard pages separate and ordered', async () => {
  document.body.innerHTML = '<div class="sheet__page">First</div><div class="sheet__page">Second</div>';
  await pagesToPdf([...document.querySelectorAll('.sheet__page')], 1122.5, 1587.33, 'Brief.pdf');
  const copy = sentDocument();
  expect([...copy.querySelectorAll('.pdf-page')].map((node) => node.textContent)).toEqual(['First', 'Second']);
  expect(copy.querySelector('style').textContent).toContain('break-after: page');
});

test('reports missing pages and unavailable server without printing a fallback', async () => {
  await expect(pagesReady('.missing-page', 1, 0)).rejects.toThrow('Pages did not finish loading');
  await expect(pagesToPdf([], 1280, 720, 'Empty.pdf')).rejects.toThrow('No pages to print');
  global.fetch.mockResolvedValue({ ok: false, json: async () => ({}) });
  document.body.innerHTML = '<div class="slide__page">Text</div>';
  await expect(pagesToPdf([document.querySelector('.slide__page')], 1280, 720, 'Brief.pdf')).rejects.toThrow('Сервис PDF недоступен');
  expect(document.querySelector('iframe')).toBeNull();
  expect(window.print).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
});

test('reports missing images instead of exporting a blank map', async () => {
  global.fetch.mockResolvedValue({ ok: false });
  document.body.innerHTML = '<div class="slide__page"><img src="/missing.png" alt=""/></div>';
  await expect(pagesToPdf([document.querySelector('.slide__page')], 1280, 720, 'Brief.pdf')).rejects.toThrow('Could not load an image');
  expect(document.querySelector('iframe')).toBeNull();
  expect(download).not.toHaveBeenCalled();
});
