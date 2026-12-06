import { nativeEthnicity, authoredLanguages, authoredEthnicitySource } from './nativeEthnicity';

test.each(['Прочие', 'Остальные жители'])('uses source percentages and authored palette for %s', (category) => {
  const source = { categories: ['A', 'B', category], sourceIndices: [1, 2, 6],
    series: [{ values: [.583, .221, .028] }] };
  const before = JSON.stringify(source);
  const element = { chart: { legend: { pos: 'r' }, categories: ['A', 'B', 'C', 'D', 'Прочие'],
    series: [{ points: ['#1E3B56', '#3F94CE', '#80B5DC', '#C0DAEE', '#D9D9D9'], labels: { font: { sz: 10.67 } } }] } };
  const result = nativeEthnicity(element, source);
  expect(result.series[0].values).toEqual([58.3, 22.1, 2.8]);
  expect(result.series[0].points).toEqual(['#1E3B56', '#3F94CE', '#D9D9D9']);
  expect(result.series[0].labels.showVal).toBe(true);
  expect(result.pieLabelPosition).toBe('ctr');
  expect(JSON.stringify(source)).toBe(before);
});

test('preserves an authored label color when an earlier ethnic slot is empty', () => {
  const element = { chart: { legend: {}, categories: ['A', 'B', 'C'],
    series: [{ points: ['#1E3B56', '#3F94CE', '#80B5DC'],
      labels: { points: { 1: { font: { color: '#FFFFFF' } } } } }] } };
  const source = { categories: ['B', 'C'], sourceIndices: [2, 3], series: [{ values: [.6, .4] }] };
  const { points } = nativeEthnicity(element, source).series[0].labels;
  expect(points[0].font.color).toBe('#FFFFFF');
  expect(points[1].font.color).toBe('#000000');
});

test('keeps six distinct colors when the source adds a sixth ethnic group', () => {
  const element = { chart: { legend: {}, extraPointColor: '#586C76',
    categories: ['A', 'B', 'C', 'D', 'Прочие'], series: [{
      points: ['#1E3B56', '#3F94CE', '#80B5DC', '#C0DAEE', '#D9D9D9'],
    }] } };
  const source = { categories: ['A', 'B', 'C', 'D', 'E', 'Прочие'], sourceIndices: [1, 2, 3, 4, 5, 6],
    series: [{ values: [.4, .2, .1, .1, .1, .1] }] };
  expect(new Set(nativeEthnicity(element, source).series[0].points).size).toBe(6);
});

test('uses the authored bullet list and clears every unused language and religion sample paragraph', () => {
  const element = { text: { paragraphs: Array.from({ length: 3 }, () => ({ bullet: '•', marginLeft: 7.6 })) } };
  const result = authoredLanguages(element, { off_lang_1: 'Английский', off_lang_4: 'Тамильский', local_lang_1: 'Малайский' });
  expect(result.map(paragraph => paragraph.runs.join(''))).toEqual(['Официальные: Английский, Тамильский', 'Местные: Малайский', '']);
  expect(result[0].bullet).toBe('•');
  expect(result[2].bullet).toBeNull();
});


test('keeps a readable partial-share note and the supplied source link without changing raw text', () => {
  const value = [['Источник: ', { t: 'example.org', href: 'https://example.org' }], ['Полная исходная заметка о долях.']];
  const before = JSON.stringify(value);
  const result = authoredEthnicitySource(value, { ethnicityTotalShare: 93 }, { eth_name_3: null, eth_value_3: 7 });
  expect(result).toEqual([value[0], ['Доли – 93%; 7% без названия.']]);
  expect(JSON.stringify(value)).toBe(before);
});
