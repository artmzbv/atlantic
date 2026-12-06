import { template3ChartStyle } from './template3ChartStyles';
import { fitsInsideSegment } from './sheetChart';
import template3 from '../data/templates/template_3/layout.json';
import malaysia from '../data/countries/MYS.json';
import brunei from '../data/countries/BRN.json';
import { prepareTemplateLayout, prepareTemplateContent } from './templateContent';
import { baseContent } from './countryContent';

test('checks full Arial percentage width and edge clearance in generation segments', () => {
  const size = 10 * 4 / 3;
  expect(fitsInsideSegment(24, '11%', size, 6)).toBe(false);
  expect(fitsInsideSegment(34, '11%', size, 6)).toBe(true);
});

const plain = value => Array.isArray(value) ? value.map(plain).join('')
  : value && typeof value === 'object' ? plain(value.runs || value.t) : String(value ?? '');

test('preserves the authored population legend frame without changing values', () => {
  const element = { name: 'pop_chart', box: [324, 1089, 259, 134], chart: {
    legend: { box: { x: .602, y: 0, w: .351, h: .599 }, font: { sz: 8, color: '#123456' } },
  } };
  const chart = { plot: { x: .1, y: .1, w: .5, h: .8 }, series: [{ name: 'Возраст', values: [20, 30, 40] }] };
  const before = JSON.stringify({ element, chart });
  const result = template3ChartStyle(element, chart);
  expect(result.legendBox).toEqual({ x: .602, y: 0, w: .351, h: .599 });
  expect(result.plot).toBe(chart.plot);
  expect(result.series).toBe(chart.series);
  expect(JSON.stringify({ element, chart })).toBe(before);
});

test.each([['BRN', brunei, 'тыс. чел'], ['MYS', malaysia, 'млн чел']])('binds %s population unit and the fourth legend entry without a legacy-id collision', (code, record, expectedUnit) => {
  const country = { code, name: code, ...record };
  const layout = prepareTemplateLayout(template3);
  const result = prepareTemplateContent(country, baseContent(country), layout);
  const unit = layout.sheets[0].elements.find(element => element.name === 'TextBox 30');
  const pop = layout.sheets[0].elements.find(element => element.name === 'pop_chart');
  expect(plain(result.pageOverrides[1].text[unit.id])).toBe(expectedUnit);
  expect(result.hidden).not.toContain(unit.id);
  expect(result.pageOverrides[1].hidden).not.toContain(unit.id);
  expect(result.pageOverrides[1].charts[pop.id].series).toHaveLength(4);
  expect(result.pageOverrides[1].charts[pop.id].legendBox.x).toBe(pop.chart.legend.box.x);
  expect(result.pageOverrides[1].charts[pop.id].legendSize).toBe(pop.chart.legend.font.sz);
  expect(result.pageOverrides[1].charts[pop.id].legendBox.h).toBeGreaterThanOrEqual(pop.chart.legend.box.h);
});

test('shortens the Malaysian tropical-fruit caption only in template3 display content', () => {
  const country = { code: 'MYS', name: 'Малайзия', ...malaysia };
  const before = JSON.stringify(country);
  const source = baseContent(country);
  const layout = prepareTemplateLayout(template3);
  const result = prepareTemplateContent(country, source, layout);
  const field = layout.sheets.flatMap(sheet => sheet.elements.map(element => ({ element, page: sheet.index })))
    .find(({ element }) => /^top_[1-4]_production_name$/.test(element.name)
      && plain(source.text[element.canonicalId || element.sourceId || element.id]) === 'Прочие тропические фрукты');
  expect(field).toBeDefined();
  expect(plain(result.pageOverrides[field.page].text[field.element.id])).toBe('Проч. тропич. фрукты');
  expect(plain(source.text[field.element.canonicalId || field.element.sourceId || field.element.id])).toBe('Прочие тропические фрукты');
  expect(result.templateTextStyles[field.element.id].preserveSize).toBe(true);
  expect(JSON.stringify(country)).toBe(before);
});
