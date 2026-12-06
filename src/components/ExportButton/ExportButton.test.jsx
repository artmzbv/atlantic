import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ExportButton from './ExportButton';
import { useSheet } from '../../contexts/SheetContext';
import { exportAllTemplate, saveBlob } from '../../utils/exportAll';
import { TEMPLATES, renderTemplate, exportCountryTemplates } from '../../utils/templates';

jest.mock('../../contexts/SheetContext', () => ({ useSheet: jest.fn() }));
jest.mock('../../utils/exportSlide', () => ({ slideFileName: () => 'country.pptx' }));
jest.mock('../../utils/exportPdf', () => ({ pagesReady: jest.fn(), pagesToPdf: jest.fn() }));
jest.mock('../../utils/slideContent', () => ({ slideSize: () => ({ w: 1, h: 1 }) }));
jest.mock('../../utils/constants/constants', () => ({ PAGES: [1, 2, 3] }));
jest.mock('../../utils/labels', () => ({ sheetFileName: () => 'country.pptx', ui: (key) => key }));
jest.mock('../../utils/exportAll', () => ({
  allOneFileName: () => 'both-one.zip', everythingFileName: () => 'both.zip',
  allTemplateFileName: (template) => `Все_страны_${template.id}.zip`,
  exportAllOne: jest.fn(), exportEverything: jest.fn(), exportAllTemplate: jest.fn(), saveBlob: jest.fn(),
  exportableCountries: (countries) => countries.filter((country) => country.hasContent),
}));
jest.mock('../../utils/templates', () => ({
  TEMPLATES: [{ id: 'template_1', label: 'Шаблон 1' }, { id: 'template_3', label: 'Шаблон 3' }],
  countryTemplatesFileName: () => 'country-both.zip', exportCountryTemplates: jest.fn(),
  renderTemplate: jest.fn(), templateFileName: (country, template) => `${country.name}_${template.id}.pptx`,
  resolveTemplate: (id) => ({ id, label: id === 'template_3' ? 'Шаблон 3' : 'Шаблон 1' }),
}));

let container;
let root;
let context;
const click = async (node) => act(async () => { node.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
// ReactDOM roots require act; this helper does not call Testing Library utilities.
// eslint-disable-next-line testing-library/no-unnecessary-act
const render = async () => act(async () => { root.render(<ExportButton />); });
const selected = () => Array.from(container.querySelectorAll('[role="menuitem"]')).find((node) => node.textContent.includes('Страны –'));

beforeEach(() => {
  jest.clearAllMocks();
  TEMPLATES.splice(0, TEMPLATES.length, { id: 'template_1', label: 'Шаблон 1' }, { id: 'template_3', label: 'Шаблон 3' });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  context = { country: { code: 'BRN', name: 'Бруней' }, countryName: 'Бруней',
    countries: Array.from({ length: 12 }, (_, index) => ({ code: String(index), hasContent: true })),
    content: {}, setPrinting: jest.fn(), sheetLayout: { w: 1, h: 1 }, templateId: 'template_3' };
  useSheet.mockImplementation(() => context);
  exportAllTemplate.mockResolvedValue({ blob: new Blob(['zip']), failed: [] });
});

afterEach(async () => { await act(async () => { root.unmount(); }); container.remove(); });

test('download menu identifies the selected template and preserves all three existing actions', async () => {
  await render(); await click(container.querySelector('.export__button'));
  expect(container.querySelectorAll('[role="menuitem"]')).toHaveLength(4);
  expect(selected().textContent).toBe('Страны – шаблон 312 отдельных PPTX в ZIP');
  context = { ...context, templateId: 'template_1' }; await render();
  expect(selected().textContent).toBe('Страны – шаблон 112 отдельных PPTX в ZIP');
});

test('selected-template export keeps the chosen template while showing progress and saves its ZIP name', async () => {
  let finish;
  let args;
  exportAllTemplate.mockImplementation((options) => {
    args = options; options.onProgress(3, 12);
    return new Promise((resolve) => { finish = resolve; });
  });
  await render(); await click(container.querySelector('.export__button')); await click(selected());
  expect(args.template.id).toBe('template_3'); expect(args.countries).toHaveLength(12);
  expect(container.querySelector('.export__button').textContent).toBe('Шаблон 3: 3 из 12');
  expect(container.querySelector('.export__button_all').disabled).toBe(true);
  context = { ...context, templateId: 'template_1' }; await render();
  expect(container.querySelector('.export__button').textContent).toBe('Шаблон 3: 3 из 12');
  const blob = new Blob(['zip']); await act(async () => { finish({ blob, failed: [] }); });
  expect(saveBlob).toHaveBeenCalledWith(blob, 'Все_страны_template_3.zip');
});

test('clicking the progress button cancels the selected-template batch without saving a partial ZIP', async () => {
  let finish;
  let args;
  exportAllTemplate.mockImplementation((options) => { args = options; options.onProgress(1, 12); return new Promise((resolve) => { finish = resolve; }); });
  await render(); await click(container.querySelector('.export__button')); await click(selected());
  expect(args.isStopped()).toBe(false); await click(container.querySelector('.export__button')); expect(args.isStopped()).toBe(true);
  await act(async () => { finish(null); }); expect(saveBlob).not.toHaveBeenCalled();
});

test('downloads a direct PPTX and shows single-template captions when only template three is active', async () => {
  TEMPLATES.shift();
  const blob = new Blob(['pptx']);
  renderTemplate.mockResolvedValue(blob);
  await render(); await click(container.querySelector('.export__button'));
  expect(container.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
  expect(container.textContent).toContain('Эта страна – шаблон 3');
  expect(container.textContent).toContain('одна общая презентация в ZIP');
  expect(container.textContent).not.toContain('два шаблона');
  const one = Array.from(container.querySelectorAll('[role="menuitem"]')).find(node => node.textContent.includes('Эта страна'));
  await click(one);
  expect(renderTemplate).toHaveBeenCalledWith(expect.objectContaining({ code: 'BRN' }), context.content, expect.objectContaining({ id: 'template_3' }));
  expect(exportCountryTemplates).not.toHaveBeenCalled();
  expect(saveBlob).toHaveBeenCalledWith(blob, 'Бруней_template_3.pptx');
});

test('restoring two active templates restores the existing country ZIP download', async () => {
  const blob = new Blob(['zip']);
  exportCountryTemplates.mockResolvedValue(blob);
  await render(); await click(container.querySelector('.export__button'));
  await click(container.querySelector('[role="menuitem"]'));
  expect(exportCountryTemplates).toHaveBeenCalledWith({ country: expect.objectContaining({ code: 'BRN' }), content: context.content });
  expect(renderTemplate).not.toHaveBeenCalled();
  expect(saveBlob).toHaveBeenCalledWith(blob, 'country-both.zip');
});
