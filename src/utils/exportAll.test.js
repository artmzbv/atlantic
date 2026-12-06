import JSZip from 'jszip';
import { renderTemplate, TEMPLATES } from './templates';
import { exportEverything, exportAllOne, exportAllTemplate, allTemplateFileName, allFileName } from './exportAll';
import { createMerger } from './mergePptx';

jest.mock('../data/countries', () => ({
  COUNTRIES: [
    { code: 'KEN', name: 'Кения', hasContent: true },
    { code: 'MDG', name: 'Мадагаскар', hasContent: true },
    { code: 'TCD', name: 'Чад', hasContent: false },
  ],
}));
jest.mock('./countryContent', () => ({ baseContent: () => ({ text: {}, hidden: [] }) }));
jest.mock('./mergePptx', () => ({ createMerger: jest.fn() }));
jest.mock('./templates', () => ({
  TEMPLATES: [{ id: 'template_1', label: 'Шаблон 1' }, { id: 'template_3', label: 'Шаблон 3' }],
  renderTemplate: jest.fn(),
  templateFileName: (country, template) => `${country.name}_${template.id}.pptx`,
}));

const unzip = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(JSZip.loadAsync(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsArrayBuffer(blob);
});

beforeEach(() => {
  renderTemplate.mockReset();
  renderTemplate.mockResolvedValue(new Uint8Array([1, 2, 3]));
  createMerger.mockResolvedValue({ append: jest.fn(), finish: jest.fn().mockResolvedValue({ file: new Uint8Array([1]) }) });
});

test('exports both templates for every country with content', async () => {
  const onProgress = jest.fn();
  const result = await exportEverything({ onProgress, isStopped: () => false });
  const zip = await unzip(result.blob);
  expect(Object.keys(zip.files).filter((name) => !zip.files[name].dir)).toEqual([
    'Кения/Кения_template_1.pptx', 'Кения/Кения_template_3.pptx',
    'Мадагаскар/Мадагаскар_template_1.pptx', 'Мадагаскар/Мадагаскар_template_3.pptx',
  ]);
  expect(renderTemplate).toHaveBeenCalledTimes(4);
  expect(result.failed).toEqual([]);
  expect(onProgress).toHaveBeenLastCalledWith(4, 4);
});

test('keeps successful outputs and identifies the template that failed', async () => {
  renderTemplate.mockRejectedValueOnce(new Error('Ошибка шаблона'));
  const result = await exportEverything({ onProgress: () => {}, isStopped: () => false });
  const zip = await unzip(result.blob);
  expect(zip.file('Кения/Кения_template_3.pptx')).toBeTruthy();
  expect(await zip.file('errors.txt').async('string')).toContain('Кения · Шаблон 1: Ошибка шаблона');
  expect(result.failed).toEqual(['Кения · Шаблон 1: Ошибка шаблона']);
});

test('cancels before rendering a template', async () => {
  const result = await exportEverything({ onProgress: () => {}, isStopped: () => true });
  expect(result).toBeNull();
  expect(renderTemplate).not.toHaveBeenCalled();
});


const twelve = ['BRN', 'VNM', 'IDN', 'CHN', 'MYS', 'SGP', 'THA', 'PHL', 'USA', 'KOR', 'JPN', 'MEX']
  .map((code) => ({ code, name: code, hasContent: true }));

test.each(['template_1', 'template_3'])('exports exactly twelve separate PPTX files of %s', async (id) => {
  const template = TEMPLATES.find((item) => item.id === id);
  const onProgress = jest.fn();
  const result = await exportAllTemplate({ template, countries: twelve, onProgress });
  const zip = await unzip(result.blob);
  expect(Object.keys(zip.files).filter((name) => !zip.files[name].dir)).toEqual(
    twelve.map((country) => `${country.name}_${id}.pptx`)
  );
  expect(renderTemplate).toHaveBeenCalledTimes(12);
  expect(renderTemplate.mock.calls.every((call) => call[2] === template)).toBe(true);
  expect(onProgress).toHaveBeenNthCalledWith(1, 0, 12);
  expect(onProgress).toHaveBeenLastCalledWith(12, 12);
  expect(allTemplateFileName(template)).toBe(`Все_страны_${id}.zip`);
  expect(result.failed).toEqual([]);
});

test('selected-template export skips unavailable countries and reports failures for that template only', async () => {
  renderTemplate.mockRejectedValueOnce(new Error('Не удалось собрать'));
  const template = TEMPLATES[1];
  const result = await exportAllTemplate({ template, countries: [...twelve, { code: 'XXX', name: 'Нет данных', hasContent: false }] });
  const zip = await unzip(result.blob);
  expect(renderTemplate).toHaveBeenCalledTimes(12);
  expect(Object.keys(zip.files).filter((name) => !zip.files[name].dir && name.endsWith('.pptx'))).toHaveLength(11);
  expect(result.failed).toEqual(['BRN · Шаблон 3: Не удалось собрать']);
  expect(await zip.file('errors.txt').async('string')).toContain('BRN · Шаблон 3');
  expect(Object.keys(zip.files).some((name) => name.includes('template_1'))).toBe(false);
});

test('selected-template cancellation stops before the next country and does not return a partial download', async () => {
  let stopped = false;
  renderTemplate.mockImplementationOnce(async () => { stopped = true; return new Uint8Array([1]); });
  const result = await exportAllTemplate({ template: TEMPLATES[0], countries: twelve, isStopped: () => stopped });
  expect(result).toBeNull();
  expect(renderTemplate).toHaveBeenCalledTimes(1);
});

test('selected-template export rejects an unregistered template before rendering', async () => {
  await expect(exportAllTemplate({ template: { id: 'template_2' }, countries: twelve })).rejects.toThrow('Выберите шаблон');
  expect(renderTemplate).not.toHaveBeenCalled();
});

test('all-country and merged exports exclude template one when it is inactive', async () => {
  const inactive = TEMPLATES.shift();
  try {
    const result = await exportEverything({ countries: twelve });
    const archive = await unzip(result.blob);
    expect(Object.keys(archive.files).filter(name => name.endsWith('.pptx'))).toHaveLength(12);
    expect(Object.keys(archive.files).some(name => name.includes('template_1'))).toBe(false);
    expect(renderTemplate.mock.calls.every(call => call[2].id === 'template_3')).toBe(true);
    expect(allFileName()).toBe('Все_страны_template_3.zip');
    await expect(exportAllTemplate({ template: inactive, countries: twelve })).rejects.toThrow('Выберите шаблон');
    renderTemplate.mockClear();
    const merged = await exportAllOne({ countries: twelve });
    const combined = await unzip(merged.blob);
    expect(Object.keys(combined.files)).toEqual(['Все_страны_template_3.pptx']);
    expect(renderTemplate).toHaveBeenCalledTimes(12);
    expect(renderTemplate.mock.calls.every(call => call[2].id === 'template_3')).toBe(true);
  } finally {
    TEMPLATES.unshift(inactive);
  }
  expect(allFileName()).toBe('Все_страны_два_шаблона.zip');
});
