import { agroDisplayLabel, agroTextStyle } from './agroTextStyle';

const text = { pad: [9.6, 4.8, 9.6, 4.8], wrap: true,
  paragraphs: [{ runs: [{ t: 'Плантаны', sz: 9.33, font: 'Arial' }] }] };
test('keeps source font and pair center while reserving room for two lines', () => {
  const element = { name: 'top_3_production_name', box: [70, 750, 65, 15.9], text };
  const before = JSON.stringify(element);
  const result = agroTextStyle(element, { box: [70, 677, 451, 160], chart: { plot: { h: .675 }, categories: Array(10).fill('') } });
  expect(result.box[1] + result.box[3] / 2).toBeCloseTo(757.95);
  expect(result.box[3]).toBeCloseTo(20.6);
  expect(result.style.pad).toEqual([0, 0, 0, 0]);
  expect(result.style.paragraphs[0].runs[0].sz).toBe(9.33);
  expect(result.style.paragraphs[0].lineSpacing).toBe(1);
  expect(result.style.preserveSize).toBe(true);
  expect(JSON.stringify(element)).toBe(before);
});
test('source caption widens without changing original source font or y', () => {
  const element = { name: 'agro_source', box: [716, 1229, 94, 19], text };
  const result = agroTextStyle(element);
  expect(result.box).toEqual([716, 1229, 260, 19]);
  expect(result.style.preserveSize).toBe(true);
  expect(result.style.wrap).toBe(false);
});
test('leaves unrelated sections and missing chart labels alone', () => {
  expect(agroTextStyle({ name: 'food_source', box: [1, 2, 3, 4], text })).toBeNull();
  expect(agroTextStyle({ name: 'top_3_production_name', box: [1, 2, 3, 4], text })).toBeNull();
});


test('uses the tropical-fruit display alias only in template3 and leaves canonical names intact', () => {
  const value = 'Прочие тропические фрукты';
  expect(agroDisplayLabel(value, 'template_3')).toBe('Проч. тропич. фрукты');
  expect(agroDisplayLabel(value, 'template_1')).toBe(value);
  expect(agroDisplayLabel('Прочие овощи', 'template_3')).toBe('Прочие овощи');
});
