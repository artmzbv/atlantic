import { populationChartStyle } from './populationChartStyle';
import first from '../data/templates/template_1/layout.json';
import third from '../data/templates/template_3/layout.json';
import brunei from '../data/countries/BRN.json';
import vietnam from '../data/countries/VNM.json';
import singapore from '../data/countries/SGP.json';

describe.each([first, third])('Population labels with native display units', (layout) => {
  const slot = layout.sheets.flatMap((page) => page.elements).find((element) => element.name === 'pop_chart');
  test.each([[brunei, 1], [singapore, 1], [vietnam, 1000]])('keeps one display scale for $0.code', (country, unit) => {
    const original = country.charts['p2-pop_chart'];
    const snapshot = JSON.stringify(original);
    const result = populationChartStyle(slot, original);
    expect(result.valDispUnit).toBe(unit);
    expect(result.nativeLabelNumFmt).toBe('#,##0');
    expect(result.labelNumFmt).toBe('#,##0');
    expect(result.valNumFmt).toBe('#,##0');
    expect(result.secondaryValNumFmt).toBe('#,##0');
    expect(result.series).toBe(original.series);
    expect(JSON.stringify(original)).toBe(snapshot);
  });
});

test('does not alter other chart styles', () => {
  const chart = { labelNumFmt: '0.0%', series: [] };
  expect(populationChartStyle({ name: 'generation_chart' }, chart)).toBe(chart);
});
