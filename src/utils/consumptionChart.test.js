
import { applyContent } from './content';
import { prepareTemplateContent } from './templateContent';

const country = { code: 'BRN', name: 'Бруней' };
const chartId = 'p2-consumption_chart';
const chart = {
  id: 'p2-consumption chart', name: 'consumption chart', kind: 'chart', box: [856, 397, 209, 165],
  chart: {
    kind: 'doughnut', categories: ['Питание', 'Жильё'], holeSize: 55,
    legend: { pos: 'r', font: { sz: 8 } },
    series: [{ values: [.6, .4], points: { 0: '#162C41', 1: '#0070C0' }, labels: {
      numFmt: '0%', showVal: true, font: { sz: 8, color: '#FFFFFF' },
    } }],
  },
};
const subtitle = {
  id: 'p2-consumption_subtitle', name: 'consumption_subtitle', kind: 'text', box: [857, 375, 196, 23],
  text: { paragraphs: [{ runs: [{ t: 'Расходы населения, %, 2025 г.', sz: 10.67 }] }],
    pad: [9.6, 4.8, 9.6, 4.8], anchor: 'flex-start', wrap: false },
};
const layout = { templateId: 'template_3', sheets: [{ index: 2, elements: [chart, subtitle] }] };
const render = (record, forPowerPoint = false) => prepareTemplateContent(
  country, { charts: { [chartId]: record } }, layout, { forPowerPoint },
).pageOverrides[2];

test.each([false, true])('keeps template styling and binds national expenses, forPowerPoint=%s', (forPowerPoint) => {
  const record = {
    categories: ['Медицина', 'Прочее'], series: [{ values: [.08, .92] }],
    source: 'Национальная статистика', sourceYear: 2024,
  };
  const result = render(record, forPowerPoint);
  const applied = applyContent(chart, result);
  expect(applied.box).toEqual(chart.box);
  expect(result.hidden).not.toContain(chart.id);
  expect(applied.chart).toMatchObject({
    kind: 'doughnut', holeSize: 55, legend: chart.chart.legend, categories: record.categories,
    series: [{ ...chart.chart.series[0], values: record.series[0].values }],
  });
  expect(result.text[subtitle.id]).toEqual([['Расходы населения, %, 2024 г.']]);
});

test.each([
  null,
  { categories: ['Питание', 'Жильё'], series: [{ values: [.1] }] },
  { categories: ['Питание'], series: [{ values: [0] }] },
])('suppresses donor values and year when a national chart is missing or unusable', (record) => {
  const result = render(record);
  expect(result.charts[chart.id]).toBeNull();
  expect(result.hidden).toContain(chart.id);
  expect(result.text[subtitle.id]).toEqual([['Расходы населения, % – н/д']]);
});

test('keeps the subtitle free of a sample year when the record omits the year', () => {
  const result = render({ categories: ['Питание'], series: [{ values: [1] }] });
  expect(result.text[subtitle.id]).toEqual([['Расходы населения, %']]);
});

