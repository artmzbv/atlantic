import template1 from '../data/templates/template_1/layout.json';
import china from '../data/countries/CHN.json';
import brunei from '../data/countries/BRN.json';
import { prepareTemplateContent, prepareTemplateLayout } from './templateContent';
import { applyContent } from './content';
import { niceScale, barLabelWidth } from './sheetChart';

const worldCountry = value => ({ ...value, data: { ...value.data, resources_rank_scope: 'world' } });
const resourceLayout = (scale = 1) => {
 const elements = template1.sheets[0].elements.filter(el => el.name === 'top_com_chart' || /^top_com_(?:text|\d+_rank)$/.test(el.name));
 return prepareTemplateLayout({ templateId: scale === 1 ? 'template_1' : 'template_2', sheets: [{ index: 1, elements: elements.map(el => ({ ...el,
  box: scale === 1 ? el.box : [574.08 + (el.box[0] - 543.82) * scale, 393.6 + (el.box[1] - 1355.16) * scale, el.box[2] * scale, el.box[3] * scale] })) }] });
};

test.each([1, 490.56 / 301.65])('keeps near-100%% bar labels and world ranks separate inside the frame at scale %f', scale => {
 const layout = resourceLayout(scale);
 const before = JSON.stringify(layout);
 const slot = layout.sheets[0].elements.find(el => el.name === 'top_com_chart');
 const prepared = prepareTemplateContent(worldCountry(china), china, layout).pageOverrides[1];
 const drawn = applyContent(slot, prepared).chart;
 expect(prepared.charts[slot.id].plotLayout).toBe(true);
 const numbers = drawn.series.flatMap(series => series.values || []).filter(Number.isFinite);
 const axis = niceScale(numbers, { ...drawn.axis, valUnit: drawn.valUnit, valCeiling: drawn.valCeiling, valHeadroom: drawn.valHeadroom });
 const plot = drawn.plot;
 const barEnd = slot.box[0] + slot.box[2] * (plot.x + plot.w * Math.max(...numbers) / axis.max);
 const labelEnd = barEnd + 6 + barLabelWidth(drawn, drawn.series[0].labels.font.sz, drawn.labelNumFmt);
 const right = slot.box[0] + slot.box[2] - 2;
 const rankTextWidth = .56 * (drawn.categories.length > 10 ? 5 : 9.33) * drawn.rankChars;
 expect(right - rankTextWidth).toBeGreaterThanOrEqual(labelEnd + 7.99);
 expect(plot.w).toBeLessThanOrEqual(slot.chart.plot.w);
 expect([plot.x, plot.y, plot.h]).toEqual([slot.chart.plot.x, slot.chart.plot.y, slot.chart.plot.h]);
 for (let index = 1; index <= 10; index++) {
  const box = prepared.boxes[`p1-top_com_${index}_rank`];
  expect(box[0] + box[2]).toBeCloseTo(right, 8);
  expect(box[1] + box[3] / 2).toBeCloseTo(slot.box[1] + slot.box[3] * (plot.y + plot.h * (index - .5) / drawn.categories.length), 8);
 }
 expect(JSON.stringify(layout)).toBe(before);
});

test('keeps the original plot width for low-share Brunei while moving the rank column', () => {
 const layout = resourceLayout();
 const chart = layout.sheets[0].elements.find(el => el.name === 'top_com_chart');
 const page = prepareTemplateContent(worldCountry(brunei), brunei, layout).pageOverrides[1];
 expect(page.charts[chart.id].plot.w).toBe(chart.chart.plot.w);
 expect(page.hidden).toContain('p1-top_com_3_rank');
});
