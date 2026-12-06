import { externalDebtText, hasExternalDebtRecord } from './externalDebt';
import { TEMPLATES, contentForTemplatePage } from './templates';
import { prepareTemplateContent } from './templateContent';
import { baseContent } from './countryContent';
import { applyContent } from './content';
import listing from '../data/countries/list.json';

const flat = value => Array.isArray(value) ? value.map(flat).join('')
  : value && typeof value === 'object' ? flat(value.paragraphs ?? value.runs ?? value.t) : String(value ?? '');
const load = code => {
  const source = require(`../data/countries/${code}.json`);
  return { ...listing.find(country => country.code === code), ...source };
};

test('only changes the explicit current debt dataset', () => {
  expect(hasExternalDebtRecord({ debt_source_sheet: 'debt', debt_status: 'zero' })).toBe(true);
  expect(hasExternalDebtRecord({})).toBe(false);
  expect(externalDebtText({ name: 'other' }, [], {}, 'template_3')).toBeNull();
});

test.each(TEMPLATES)('binds current debt sources and keeps real zero/missing captions visible in $id', template => {
  for (const code of ['VNM', 'SGP', 'BRN']) {
    const country = load(code);
    const before = JSON.stringify(country);
    const prepared = prepareTemplateContent(country, baseContent(country), template.layout);
    const sheet = template.layout.sheets.find(sheet => sheet.elements.some(element => element.name === 'debt_treemap'));
    const content = contentForTemplatePage(prepared, sheet.index);
    for (const name of ['debt_caption', 'debt_source', 'debt_note']) {
      const element = sheet.elements.find(element => element.name === name);
      expect(content.hidden).not.toContain(element.id);
      const actual = applyContent(element, content);
      expect(flat(actual.text).trim()).not.toBe('');
      if (name === 'debt_source') expect(flat(actual.text)).toBe(flat(country.text['p1-debt_source']));
      if (name === 'debt_note' && code !== 'VNM') {
        const slot = sheet.elements.find(element => element.name === 'debt_treemap');
        expect(content.boxes[element.id][0]).toBeCloseTo(slot.box[0] + 9.5, 6);
        expect(content.boxes[element.id][1]).toBeCloseTo(slot.box[1] + 9.5, 6);
        expect(prepared.templateBoxes[element.id]).toBeUndefined();
      }
      if (name === 'debt_caption') {
        const text = flat(actual.text);
        expect(text).toContain(code === 'VNM' ? '8% ВВП' : code === 'SGP' ? '0% ВВП' : 'нет данных');
        expect(text).toMatch(/PPG|публичный и гарантированный/u);
        if (code !== 'BRN') expect(actual.text.paragraphs).toHaveLength(2);
      }
    }
    const marker = sheet.elements.find(element => element.name === 'debt_rect');
    expect(content.hidden.includes(marker.id)).toBe(code !== 'VNM');
    const chart = content.charts['p1-debt_treemap'];
    if (code === 'VNM') expect(chart.nodes.reduce((sum, node) => sum + node.value, 0)).toBeCloseTo(country.data.ppg_debt_to_gdp_pct / 100, 12);
    else expect(chart).toBeNull();
    expect(JSON.stringify(country)).toBe(before);
  }
});

test('uses the empty chart area for complete supplied explanations without shrinking', () => {
  const country = load('BRN');
  const source = { name: 'debt_note', box: [800, 600, 100, 40],
    text: { pad: [6, 3, 6, 3], anchor: 'flex-start' } };
  const actual = externalDebtText(source, country.text['p1-debt_note'], country.data, 'template_3', { box: [560, 560, 320, 160] });
  expect(actual.box).toEqual([569.5, 569.5, 301, 141]);
  expect(flat(actual.value)).toBe(flat(country.text['p1-debt_note']));
  expect(actual.style.preserveSize).toBe(true);
});


const noteElement = { name: 'debt_note', box: [800, 600, 100, 40],
  text: { pad: [6, 3, 6, 3], anchor: 'flex-start' } };
const emptyDebtChart = { box: [560, 560, 320, 160] };

test.each(['reported', 'zero', 'unavailable'])('preserves supplied rich note paragraphs for %s without changing the source style', status => {
  const supplied = [
    { runs: [{ t: 'PPG – отдельный показатель охвата.', b: true, color: '#112C3F' }], spaceAfter: 4 },
    [{ t: 'Источник и пояснение', href: 'https://databank.worldbank.org/source/qeds' }, ' сохранены отдельным абзацем.'],
  ];
  const before = JSON.stringify(supplied);
  for (const template of ['template_1', 'template_3']) {
    const actual = externalDebtText(noteElement, supplied,
      { debt_source_sheet: 'debt', debt_status: status }, template, emptyDebtChart);
    expect(actual.value).toBe(supplied);
    expect(actual.value).toHaveLength(2);
    expect(actual.value[0].runs[0].b).toBe(true);
    expect(actual.value[1][0].href).toBe('https://databank.worldbank.org/source/qeds');
    expect(actual.style).toEqual({ pad: [6, 3, 6, 3], anchor: 'flex-start', wrap: true, preserveSize: true });
    expect(actual.box).toEqual(status === 'reported' ? undefined : [569.5, 569.5, 301, 141]);
  }
  expect(JSON.stringify(supplied)).toBe(before);
});

test('keeps the missing Saudi PPG note separate from the supplied General government alternative', () => {
  const supplied = [
    [{ t: 'Сопоставимые данные по внешнему PPG-долгу отсутствуют.', b: true }],
    ['Другой показатель: внешний долг сектора государственного управления – 9% ВВП (IV квартал 2024 г.).'],
    [{ t: 'Источник: QEDS', href: 'https://databank.worldbank.org/source/qeds' }],
  ];
  const actual = externalDebtText(noteElement, supplied,
    { debt_source_sheet: 'debt', debt_status: 'unavailable', ppg_debt_to_gdp_pct: null,
      debt_alt_coverage: 'General government', debt_alt_value_pct_gdp: 9.0037 }, 'template_3', emptyDebtChart);
  expect(actual.value).toEqual(supplied);
  expect(actual.value).toHaveLength(3);
  expect(flat(actual.value[0])).toContain('PPG-долгу отсутствуют');
  expect(flat(actual.value[1])).toContain('Другой показатель');
  expect(flat(actual.value[1])).toContain('9% ВВП');
  expect(actual.box).toEqual([569.5, 569.5, 301, 141]);
});

test.each([
  ['reported', 'PPG – публичный и гарантированный государством внешний долг.'],
  ['zero', 'Нулевое значение относится к PPG, а не к совокупному внешнему долгу.'],
  ['unavailable', 'Сопоставимые данные по внешнему PPG-долгу отсутствуют.'],
])('retains the existing %s fallback when every supplied run is blank', (status, expected) => {
  const actual = externalDebtText(noteElement, [['  '], [{ t: '' }]],
    { debt_source_sheet: 'debt', debt_status: status }, 'template_1', emptyDebtChart);
  expect(actual.value).toEqual([[expected]]);
  expect(actual.style.pad).toEqual([6, 3, 6, 3]);
});

test('accepts a supplied rich paragraph without flattening its runs', () => {
  const paragraph = { runs: [{ t: 'Ссылка', href: 'https://example.com' }], spaceAfter: 4 };
  const actual = externalDebtText(noteElement, paragraph,
    { debt_source_sheet: 'debt', debt_status: 'reported' }, 'template_1');
  expect(actual.value).toEqual([paragraph]);
});
