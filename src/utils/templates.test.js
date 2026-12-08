import JSZip from 'jszip';
import { exportTemplate } from './exportPptx';
import { prepareTemplateContent } from './templateContent';
import { initialMapView, worldMapSvg } from './worldMap';
import { TEMPLATE_CATALOG, TEMPLATES, exportCountryTemplates, renderTemplate, resolveTemplate } from './templates';

jest.mock('./exportPptx', () => ({ exportTemplate: jest.fn() }));
jest.mock('./templateContent', () => ({
  prepareTemplateLayout: (layout) => layout,
  prepareTemplateContent: jest.fn((country, content) => content),
}));

const unzip = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(JSZip.loadAsync(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsArrayBuffer(blob);
});

beforeEach(() => {
  exportTemplate.mockReset();
  prepareTemplateContent.mockClear();
  prepareTemplateContent.mockImplementation((country, content) => content);
  exportTemplate.mockResolvedValue({ arrayBuffer: async () => new Uint8Array([1, 3]).buffer });
});

test('activates only template three while retaining template one in the catalog', () => {
  expect(TEMPLATES.map(({ id, label, url, layout }) => ({ id, label, url, layout: layout.templateId }))).toEqual([
    { id: 'template_3', label: 'Шаблон 3', url: '/templates/template_3/template.pptx', layout: 'template_3' },
  ]);
  expect(TEMPLATE_CATALOG.template_1.layout.templateId).toBe('template_1');
});

test('preserves the second selection when the old template is replaced', () => {
  expect(resolveTemplate('template_2')).toBe(TEMPLATES[0]);
  expect(resolveTemplate(1)).toBe(TEMPLATES[0]);
  expect(resolveTemplate('template_1')).toBe(TEMPLATES[0]);
  expect(resolveTemplate('template_3')).toBe(TEMPLATES[0]);
  expect(resolveTemplate('unknown')).toBe(TEMPLATES[0]);
});

test('routes the third layout and source file through the native exporter', async () => {
  const country = { code: 'BRN', name: 'Бруней' };
  const content = { text: { title: 'Бруней' } };
  await renderTemplate(country, content, TEMPLATES[0]);
  expect(prepareTemplateContent).toHaveBeenCalledWith(country, content, TEMPLATES[0].layout, { forPowerPoint: true });
  expect(exportTemplate).toHaveBeenCalledWith({ ...country, ...content }, TEMPLATES[0].url, TEMPLATES[0].layout);
});

test('the country archive contains only active template three', async () => {
  const onProgress = jest.fn();
  const blob = await exportCountryTemplates({ country: { code: 'BRN', name: 'Бруней' }, content: {}, onProgress });
  const archive = await unzip(blob);
  expect(Object.keys(archive.files)).toEqual(['Бруней_template_3.pptx']);
  expect(exportTemplate.mock.calls.map(call => call[1])).toEqual(TEMPLATES.map(template => template.url));
  expect(onProgress).toHaveBeenLastCalledWith(1, 1);
});

test('rejects an inactive template before preparing or rendering it', async () => {
  await expect(renderTemplate({ code: 'BRN' }, {}, TEMPLATE_CATALOG.template_1)).rejects.toThrow('Шаблон недоступен');
  expect(prepareTemplateContent).not.toHaveBeenCalled();
  expect(exportTemplate).not.toHaveBeenCalled();
});

test('restoring the dormant entry restores both-template selection and export behavior', async () => {
  TEMPLATES.unshift(TEMPLATE_CATALOG.template_1);
  try {
    expect(resolveTemplate('template_1')).toBe(TEMPLATES[0]);
    expect(resolveTemplate('template_2')).toBe(TEMPLATES[1]);
    expect(resolveTemplate(1)).toBe(TEMPLATES[1]);
    const zip = await unzip(await exportCountryTemplates({ country: { code: 'BRN', name: 'Бруней' }, content: {} }));
    expect(Object.keys(zip.files)).toEqual(['Бруней_template_1.pptx', 'Бруней_template_3.pptx']);
  } finally {
    TEMPLATES.shift();
  }
});

test('passes the current camera and layer visibility to the PPTX picture', async () => {
  const active = TEMPLATES[0];
  const slot = active.layout.sheets[0].elements.find(element => element.name === 'infra_map');
  const [, , width, height] = slot.box;
  const initial = initialMapView('AUT', width, height);
  const mapView = { ...initial, x: initial.x + 1, scale: initial.scale * 1.35, angle: 30, borders: false, labels: false };
  const country = { code: 'AUT', name: 'Австрия', mapView };
  const content = { images: { other: { url: '/other.png' } } };
  await renderTemplate(country, content, active);
  const { images } = exportTemplate.mock.calls[0][0];
  const snapshot = images[slot.id];
  expect(snapshot.svg).toBe(worldMapSvg(country, width, height, mapView));
  expect(snapshot.svg).toContain('rotate(30)');
  expect(snapshot.svg).not.toContain('stroke=');
  expect(snapshot.svg).not.toContain('<text ');
  expect(snapshot).toMatchObject({ worldMap: true, crop: null, width, height, mapLabels: [] });
  expect(images.other).toEqual(content.images.other);
});

test('keeps Laos visible near Vietnam and passes map labels separately from the PPTX picture', async () => {
  const active = TEMPLATES[0];
  const { box: [, , width, height], id } = active.layout.sheets[0].elements.find(element => element.name === 'infra_map');
  const country = { code: 'VNM', name: 'Вьетнам', mapView: undefined };
  const web = worldMapSvg(country, width, height);
  expect(web).toContain('>ЛАОС</text>');

  await renderTemplate(country, {}, active);
  const snapshot = exportTemplate.mock.calls[0][0].images[id];
  expect(snapshot.svg).not.toContain('<text ');
  expect(snapshot.mapLabels.map(label => label.text)).toEqual(
    Array.from(web.matchAll(/<text [^>]+>([^<]+)<\/text>/g), match => match[1]),
  );
});

test.each([
  ['IRL', 'Ирландия', 'ВЕЛИКОБРИТАНИЯ'],
  ['PNG', 'Папуа-Новая Гвинея', 'ИНДОНЕЗИЯ'],
])('places a neighboring label entirely in the visible area near %s', (code, name, label) => {
  const { box: [, , width, height] } = TEMPLATES[0].layout.sheets[0].elements.find(element => element.name === 'infra_map');
  expect(worldMapSvg({ code, name }, width, height)).toContain('>' + label + '</text>');
});

test('moves the white fill as the selected country changes in the same viewport', () => {
  const view = initialMapView('IND', 576, 402);
  const shapes = (country, fill) => {
    const svg = worldMapSvg(country, 576, 402, view);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    return Array.from(doc.querySelectorAll('g[fill="' + fill + '"] > path'), path => path.getAttribute('d'));
  };
  const india = { code: 'IND', name: 'Индия' };
  const nepal = { code: 'NPL', name: 'Непал' };
  const [indiaShape] = shapes(india, '#FFFFFF');
  const [nepalShape] = shapes(nepal, '#FFFFFF');
  expect(indiaShape).toBeTruthy();
  expect(nepalShape).toBeTruthy();
  expect(nepalShape).not.toBe(indiaShape);
  expect(shapes(nepal, '#E3E3E3')).toContain(indiaShape);
  expect(shapes(india, '#E3E3E3')).toContain(nepalShape);
});
