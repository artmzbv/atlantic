import { populationTrendTitle } from './populationTitle';

const chart = (current, projected) => ({
  categories: ['2000', '2025', '2050'],
  series: current.map((value, index) => ({ values: [0, value, projected[index]], kind: 'bar' }))
    .concat({ values: [10, 1000, 1], kind: 'line', axis: 'secondary' }),
});

test('compares age-group totals and excludes median age', () => {
  expect(populationTrendTitle(chart([1, 2, 3], [2, 3, 4]))).toBe('Население будет расти');
  expect(populationTrendTitle(chart([2, 3, 4], [1, 2, 3]))).toBe('Население будет падать');
});

test('keeps a neutral title when totals are equal, including decimal precision', () => {
  expect(populationTrendTitle(chart([1, 2, 3], [3, 2, 1]))).toBe('Численность и возрастная структура');
  expect(populationTrendTitle(chart([.1, .2, 0], [.3, 0, 0]))).toBe('Численность и возрастная структура');
});

test('requires complete values for both requested years', () => {
  expect(populationTrendTitle(chart([1, null, 3], [2, 3, 4]))).toBe('Численность и возрастная структура');
  expect(populationTrendTitle(chart([1, 2, 3], [2, 3, undefined]))).toBe('Численность и возрастная структура');
  expect(populationTrendTitle({ categories: ['2025'], series: [] })).toBe('Численность и возрастная структура');
  expect(populationTrendTitle(null)).toBe('Численность и возрастная структура');
});
