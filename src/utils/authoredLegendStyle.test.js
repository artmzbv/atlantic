import { authoredLegendStyle } from './authoredLegendStyle';
import { nativeChartReadability } from './nativeChartReadability';
import { template3ChartStyle } from './template3ChartStyles';

const legend = { pos: 'r', box: { x: .61, y: .16, w: .29, h: .58 }, font: { sz: 8 } };
const series = [{ name: 'Саудовская Аравия', values: [.8] }, { name: 'Республика Корея', values: [.2] }];

test.each(['generation_chart', 'food_chart', 'import_chart', 'export_chart', 'pop_chart', 'ethnic_groups_chart'])(
  'restores the authored %s legend without replacing its country entries', name => {
    const element = { name: 'Native chart', semanticName: name, chart: { legend } };
    const chart = { categories: ['2024'], series, legendSize: 20, legendBox: { x: 0, y: 0, w: 1, h: 1 },
      nativeLegendPos: 'b', nativeLegendItems: { items: [{ name: 'Stale' }] } };
    const before = JSON.stringify({ element, chart });
    const result = nativeChartReadability(element, chart);
    expect(result.legendBox).toEqual(legend.box);
    expect(result.legendSize).toBe(8);
    expect(result.nativeLegendPos).toBe('r');
    expect(result.nativeLegendItems).toBeUndefined();
    expect(result.preserveAuthoredLegend).toBe(true);
    expect(result.series).toBe(series);
    expect(result.categories).toBe(chart.categories);
    expect(JSON.stringify({ element, chart })).toBe(before);
  }
);

test('keeps full trade partner names, the donor font and anchor when height must grow', () => {
  const element = { name: 'import_chart', box: [0, 0, 100, 100], chart: { legend } };
  const result = template3ChartStyle(element, { series });
  expect(result.series).toBe(series);
  expect(result.legendBox).toEqual({ ...legend.box, h: result.legendBox.h });
  expect(result.legendBox.h).toBeGreaterThanOrEqual(legend.box.h);
  expect(result.legendSize).toBe(legend.font.sz);
});

test('leaves charts without an authored native legend unchanged', () => {
  const chart = { series };
  expect(authoredLegendStyle({ name: 'food_chart', chart: {} }, chart)).toBe(chart);
  expect(authoredLegendStyle({ name: 'other_chart', chart: { legend } }, chart)).toBe(chart);
});
