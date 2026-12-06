import JSZip from 'jszip';
import { exportTemplate } from './exportPptx';
import { prepareTemplateContent } from './templateContent';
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
