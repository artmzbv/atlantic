import { foodTotalPositions, nativeFoodTotalBox, foodTotalWebBox } from './foodTotalPositions';

const source = { kind: 'bar', barDir: 'col', plot: { x: .1, y: .12, w: .8, h: .75 },
  axis: { valMin: 0, valMax: 3500, valUnit: 500, valFont: { sz: 9.33 }, valFormat: '0' } };
const prepared = { categories: ['Мир', 'Страна'], benchmarkCategoryIndex: 0, countryCategoryIndex: 1,
  valAuto: true, series: [{ values: [3016, 4000] }] };
const slots = [
  { id: 'p2-food_world_total', name: 'food_world_total', box: [1, 250, 40, 13.2] },
  { id: 'p2-food_country_total', name: 'food_country_total', box: [2, 225, 40, 13.2] },
];
const freeze = value => {
  if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); }
  return value;
};

test('centers each total over its column and preserves y, width and height', () => {
  const result = foodTotalPositions(freeze(source), freeze(prepared), freeze([100, 200, 400, 300]), freeze(slots));
  expect(result.centers).toEqual({ world: 220, country: 380 });
  expect(result.boxes).toEqual({
    'p2-food_world_total': [200, 250, 40, 13.2],
    'p2-food_country_total': [360, 225, 40, 13.2],
  });
  expect(result.plot).toEqual(source.plot);
});

test('uses prepared category order and explicit benchmark/country indices', () => {
  const result = foodTotalPositions(source, { ...prepared, categories: ['Страна', 'Мир'],
    benchmarkCategoryIndex: 1, countryCategoryIndex: 0 }, [100, 200, 400, 300], slots);
  expect(result.centers).toEqual({ world: 380, country: 220 });
});

test('supports legacy world slot and the user country alias', () => {
  const result = foodTotalPositions(source, prepared, [100, 200, 400, 300], [
    { id: 'p2-food_africa_total', box: [0, 2, 10, 10] },
    { id: 'p2-food_world_country', box: [0, 3, 12, 11] },
    { id: 'unrelated', box: [0, 4, 10, 10] },
  ]);
  expect(result.boxes).toEqual({ 'p2-food_africa_total': [215, 2, 10, 10], 'p2-food_world_country': [374, 3, 12, 11] });
});

test('derives roles from category names when explicit indices are absent', () => {
  const { benchmarkCategoryIndex, countryCategoryIndex, ...data } = prepared;
  expect(foodTotalPositions(source, { ...data, categories: ['Страна', 'Мир'] }, [100, 200, 400, 300], slots).centers)
    .toEqual({ world: 380, country: 220 });
});

test('reserves the same value-axis margin as SheetChart and leaves plot y/h unchanged', () => {
  const result = foodTotalPositions({ ...source, plot: { ...source.plot, x: .01, w: .89 } }, prepared, [100, 200, 200, 300], slots);
  expect(result.plot.x).toBe(.15);
  expect(result.plot.x + result.plot.w).toBeCloseTo(.9, 12);
  expect(result.plot.y).toBe(.12);
  expect(result.plot.h).toBe(.75);
  expect(foodTotalPositions(source, { ...prepared, plot: result.plot }, [100, 200, 200, 300], slots).plot).toEqual(result.plot);
});

test('uses all actual categories instead of assuming two bars', () => {
  const result = foodTotalPositions(source, { ...prepared, categories: ['Мир', 'Регион', 'Страна'], countryCategoryIndex: 2 }, [100, 200, 400, 300], slots);
  expect(result.categoryCenters).toHaveLength(3);
  expect(result.centers.world).toBeCloseTo(193.3333333333, 9);
  expect(result.centers.country).toBeCloseTo(406.6666666667, 9);
});

test.each([
  [source, null, [0, 0, 200, 100]],
  [source, { ...prepared, categories: [] }, [0, 0, 200, 100]],
  [{ ...source, plot: undefined }, prepared, [0, 0, 200, 100]],
  [source, prepared, [0, 0, 0, 100]],
  [{ ...source, barDir: 'bar' }, prepared, [0, 0, 200, 100]],
])('does not move labels without a valid column chart', (chart, data, box) => {
  expect(foodTotalPositions(chart, data, box, slots).boxes).toEqual({});
});

test.each(['food_world_total', 'food_africa_total', 'food_country_total', 'food_world_country'])(
  'applies the native correction only to an explicitly placed total: %s', (name) => {
    const box = Object.freeze([100, 200, 23, 13]);
    expect(nativeFoodTotalBox(name, box, true)).toEqual([100.8, 200, 23, 13]);
    expect(box).toEqual([100, 200, 23, 13]);
    expect(nativeFoodTotalBox(name, box, false)).toBe(box);
    expect(nativeFoodTotalBox(name, undefined, true)).toBeUndefined();
  }
);

test('does not move unrelated fields or alter the UI placement', () => {
  const ui = foodTotalPositions(source, prepared, [100, 200, 400, 300], slots);
  const before = JSON.stringify(ui);
  expect(nativeFoodTotalBox('food_title', ui.boxes['p2-food_world_total'], true)).toBe(ui.boxes['p2-food_world_total']);
  nativeFoodTotalBox('food_world_total', ui.boxes['p2-food_world_total'], true);
  expect(JSON.stringify(ui)).toBe(before);
});

test('web labels follow the actual rounded Recharts band, preserving source/native boxes', () => {
  const element = { box: [567.08, 638.13, 219.17, 108.16], chart: { categories: ['Мир', 'Вьетнам'],
    plot: { x: 30 / 219.17, y: .08686, w: .5596059820815038, h: .81975 } } };
  const slot = { name: 'food_world_total', box: Object.freeze([616.3622107732, 655.14, 22.76, 13.2]) };
  const result = foodTotalWebBox(slot, element, 110);
  expect(result[0] + result[2] / 2).toBeCloseTo(626.681052749, 7);
  expect(result.slice(1)).toEqual(slot.box.slice(1));
  expect(slot.box[0]).toBe(616.3622107732);
  const country = foodTotalWebBox({ ...slot, name: 'food_country_total' }, element, 110);
  expect(country[0] + country[2] / 2 - result[0] - result[2] / 2).toBeCloseTo(61.085, 8);
});
test('web adjustment skips every unrelated field', () => {
  const slot = { name: 'food_title', box: [1, 2, 3, 4] };
  expect(foodTotalWebBox(slot, {})).toBe(slot.box);
});
