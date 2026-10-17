import { columnTotalPositions, columnTotalText } from './sheetChart';

const label = (t, sz = 6) => ({ text: { paragraphs: [{ runs: [{ t, sz, b: true }] }] } });
const chart = (a, b) => ({
  categories: ['Africa', 'Country'], series: [{ values: [a, b] }],
  plot: { x: 0.2, y: 0.1, w: 0.45, h: 0.8 }, axis: { valMin: 0, valMax: 3000 },
});

beforeAll(() => { jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); });
afterAll(() => { jest.restoreAllMocks(); });

test.each(['kcal', 'ккал', 'kcal/jour'])('near-equal food totals cannot overlap (%s)', (unit) => {
  const [a, b] = columnTotalPositions(chart(2556, 2581), [0, 0, 113.54, 98.34], [
    label(`2,556 ${unit}`), label(`2,581 ${unit}`),
  ]);
  expect(a[0]).toBeGreaterThan(22.7);
  expect(b[1] + b[3] + 3).toBeLessThanOrEqual(a[1] + 0.001);
  expect(a[3]).toBeGreaterThanOrEqual(6 * 1.2);
});

test('well-separated totals keep their natural height over each bar', () => {
  const [a, b] = columnTotalPositions(chart(1500, 2800), [0, 0, 250, 170], [
    label('1500 kcal', 9.33), label('2800 kcal', 9.33),
  ]);
  expect(a[1] - b[1]).toBeCloseTo((1300 / 3000) * 170 * 0.8);
});

test.each(['kcal', 'ккал', 'kcal/jour'])('food totals show numbers without units or overlaps (%s)', (unit) => {
  const data = chart(2556, 2581);
  const box = [0, 0, 113.54, 98.34];
  const labels = [`2 556 ${unit}`, `2 581 ${unit}`].map((t) => ({ text: columnTotalText(label(t).text) }));
  expect(labels[0].text.paragraphs.map((p) => p.runs[0].t)).toEqual(['2 556']);
  expect(labels[1].text.paragraphs.map((p) => p.runs[0].t)).toEqual(['2 581']);
  const [a, b] = columnTotalPositions(data, box, labels);
  expect(a[0] + a[2] + 3).toBeLessThanOrEqual(b[0]);
  expect(Math.abs(a[1] - b[1])).toBeLessThan(1);
});

test.each([
  ['2 556 kcal', '2 556'],
  ['2\u00a0556\u00a0kcal ', '2\u00a0556'],
  ['2,556 kcal ', '2 556'],
  ['2556 ккал ', '2556'],
])('food totals preserve number spacing and exclude thousands commas: %s', (input, expected) => {
  const text = columnTotalText(label(input).text);
  expect(text.paragraphs[0].runs[0].t).toBe(expected);
  expect(columnTotalText(text)).toEqual(text);
});
