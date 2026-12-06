import { TEMPLATES, contentForTemplatePage } from './templates';
import { prepareTemplateContent } from './templateContent';
import { baseContent } from './countryContent';
import { applyContent } from './content';
import listing from '../data/countries/list.json';

const flat = value => Array.isArray(value) ? value.map(flat).join('')
  : value && typeof value === 'object' ? flat(value.paragraphs ?? value.runs ?? value.t) : String(value ?? '');

test.each(TEMPLATES)('shows the available resources and aligns all world ranks in $id', template => {
  for (const { code } of listing) {
    const country = { ...listing.find(entry => entry.code === code), ...require('../data/countries/' + code + '.json') };
    const before = JSON.stringify(country);
    const prepared = prepareTemplateContent(country, baseContent(country), template.layout);
    const sheet = template.layout.sheets.find(sheet => sheet.elements.some(element => element.name === 'top_com_chart'));
    const content = contentForTemplatePage(prepared, sheet.index);
    const slot = sheet.elements.find(element => element.name === 'top_com_chart');
    const actual = applyContent(slot, content).chart;
    const expected = country.charts['p1-top_com_chart'];
    const count = expected?.categories.length || 0;
    if (count > 10) {
      expect(actual.categories).toEqual(expected.categories);
      expect(actual.series[0].values).toEqual(expected.series[0].values);
      expect(actual.axis.catFont.sz).toBe(5);
      expect(actual.series[0].labels.font.sz).toBe(5);
      for (let index = 1; index <= count; index += 1) {
        const rank = sheet.elements.find(element => element.name === 'top_com_' + index + '_rank');
        expect(rank).toBeDefined();
        expect(content.hidden).not.toContain(rank.id);
        const rendered = applyContent(rank, content);
        expect(flat(rendered.text)).toBe(flat(country.text['p1-top_com_' + index + '_rank']));
        expect(rendered.text.paragraphs[0].align).toBe('right');
        expect(rendered.text.paragraphs[0].runs[0].sz).toBe(5);
        const center = slot.box[1] + slot.box[3] * (actual.plot.y + actual.plot.h * (index - .5) / count);
        expect(rendered.box[1] + rendered.box[3] / 2).toBeCloseTo(center, 6);
      }
    } else if (expected) {
      expect(actual.categories).toEqual(expected.categories);
      expect(actual.axis.catFont.sz).toBe(slot.chart.axis.catFont.sz);
    }
    for (let index = count + 1; index <= 20; index += 1) {
      const rank = sheet.elements.find(element => element.name === 'top_com_' + index + '_rank');
      expect(content.hidden).toContain(rank.id);
    }
    expect(JSON.stringify(country)).toBe(before);
  }
});
