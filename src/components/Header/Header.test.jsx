import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Header from './Header';
import { useSheet } from '../../contexts/SheetContext';
import { showRoute } from '../../utils/route';

jest.mock('../../contexts/SheetContext', () => ({ useSheet: jest.fn() }));
jest.mock('../CountrySelect/CountrySelect', () => () => <span>Country selector</span>);
jest.mock('../CountryNotes/CountryNotes', () => () => null);
jest.mock('../CountryThemes/CountryThemes', () => () => null);
jest.mock('../ExportButton/ExportButton', () => () => <span>Export</span>);
jest.mock('../../utils/constants/constants', () => ({ PAGES: [1, 2, 3] }));
jest.mock('../../utils/edits', () => ({ countEdits: () => 0, toCountryFile: jest.fn(), downloadJson: jest.fn() }));
jest.mock('../../utils/labels', () => ({ ui: (key) => key }));
jest.mock('../../utils/route', () => ({ showRoute: jest.fn() }));

let container;
let root;
let context;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  context = { country: { code: 'VNM' }, countries: [], page: 1, edits: {}, templateId: 'template_3',
    templates: [{ id: 'template_3', label: 'Шаблон 3' }], setPage: jest.fn(), setCountry: jest.fn(), setTemplateId: jest.fn() };
  useSheet.mockImplementation(() => context);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

test('hides the template selector with one active template while preserving page navigation', async () => {
  await act(async () => root.render(<Header />));
  expect(container.querySelector('[aria-label="Шаблон брифа"]')).toBeNull();
  expect(container.querySelectorAll('.header__sheets button')).toHaveLength(3);
  expect(container.textContent).toContain('Country selector');
});

test('restores both template buttons and switching when template one is reactivated', async () => {
  context.templates.unshift({ id: 'template_1', label: 'Шаблон 1' });
  const setView = jest.fn();
  await act(async () => root.render(<Header setView={setView} />));
  const buttons = container.querySelectorAll('[aria-label="Шаблон брифа"] button');
  expect(Array.from(buttons).map(button => button.textContent)).toEqual(['Шаблон 1', 'Шаблон 3']);
  await act(async () => buttons[0].dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(context.setTemplateId).toHaveBeenCalledWith('template_1');
  expect(setView).toHaveBeenCalledWith('sheet');
  expect(showRoute).toHaveBeenCalledWith('sheet', 'VNM');
});
