import { TEMPLATES, contentForTemplatePage } from './templates';
import { prepareTemplateContent } from './templateContent';
import { applyContent } from './content';
import { baseContent } from './countryContent';
import listing from '../data/countries/list.json';

const flat = value => Array.isArray(value) ? value.map(flat).join('')
  : value && typeof value === 'object' ? flat(value.paragraphs ?? value.runs ?? value.t) : String(value ?? '');

test('places exports above imports and keeps the ten totals with their chart in template_3', () => {
  const template = TEMPLATES.find(template => template.id === 'template_3');
  const sheet = template.layout.sheets.find(sheet => sheet.elements.some(element => element.name === 'import_chart'));
  const exportChart = sheet.elements.find(element => element.name === 'export_chart');
  const importChart = sheet.elements.find(element => element.name === 'import_chart');
  expect(exportChart.box[1]).toBeLessThan(importChart.box[1]);

  for (const country of listing) {
    const full = { ...country, ...require(`../data/countries/${country.code}.json`) };
    const prepared = prepareTemplateContent(full, baseContent(full), template.layout);
    const content = contentForTemplatePage(prepared, sheet.index);
    for (const [side, prefix, chart] of [['export', 'exp', exportChart], ['import', 'imp', importChart]]) {
      const series = content.charts[chart.id].series;
      series.forEach((_, index) => {
        const element = sheet.elements.find(item => item.name === `sum_${index + 1}_${prefix}`);
        const actual = applyContent(element, content);
        expect(flat(actual.text)).toMatch(/^\d[\d\s]*,\d{3}$/u);
        expect(actual.text.paragraphs[0].runs[0].sz).toBe(element.text.paragraphs[0].runs[0].sz);
      });
      for (let index = 1; index <= 10; index += 1) {
        const element = sheet.elements.find(element => element.name === `${prefix}_tot_${index}`);
        const amount = full.data[`${side}_c${index}_total`] / 1000;
        const expected = amount.toLocaleString('ru-RU', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
        const actual = applyContent(element, content);
        expect(flat(actual.text)).toBe(expected);
        expect(content.hidden).not.toContain(element.id);
        expect(actual.text.paragraphs[0].runs[0].sz).toBe(element.text.paragraphs[0].runs[0].sz);
        expect(actual.box[1]).toBeGreaterThan(chart.box[1]);
        expect(actual.box[1]).toBeLessThan(chart.box[1] + chart.box[3]);
      }
    }
  }
});
