import { prepareTemplateContent, prepareTemplateLayout } from './templateContent';

const plain = value => Array.isArray(value) ? value.map(plain).join('')
  : value && typeof value === 'object' ? plain(value.runs || value.t) : String(value ?? '');
const text = name => ({ id: `p1-${name}`, name, kind: 'text', targetPage: 1, box: [0, 0, 250, 25],
  text: { pad: [0, 0, 0, 0], paragraphs: [{ runs: [{ t: 'S', sz: 11 }] }] } });
const country = data => ({ code: 'MEX', name: 'Мексика', data: { sourceProfile: 'selected-countries', ...data } });
const layout = elements => prepareTemplateLayout({ templateId: 'template_2', templateCountry: 'GHA', sheets: [{ index: 1, elements }] });

test('binds the actual language column names and displays ethnic percentages without dividing them twice', () => {
  const target = layout(['off_lang_4', 'local_lang_7', 'eth_name_1', 'eth_value_1'].map(text));
  const value = country({ off_lang_4: 'Тамильский', local_lang_7: 'Отоми', eth_name_1: 'Группа', eth_value_1: 67.75 });
  const result = prepareTemplateContent(value, {}, target).pageOverrides[1];
  expect(plain(result.text['p1-off_lang_4'])).toBe('Тамильский');
  expect(plain(result.text['p1-local_lang_7'])).toBe('Отоми');
  expect(plain(result.text['p1-eth_name_1'])).toBe('Группа');
  expect(plain(result.text['p1-eth_value_1'])).toBe('68%');
});

test('keeps an unnamed source percentage in data while leaving its visible ethnic row empty', () => {
  const value = country({ eth_name_3: null, eth_value_3: 7 });
  const target = layout([text('eth_name_3'), text('eth_value_3'),
    { id: 'p1-eth_group_3_icon', name: 'eth_group_3_icon', kind: 'shape', box: [0, 0, 5, 5] }]);
  const result = prepareTemplateContent(value, {}, target).pageOverrides[1];
  expect(plain(result.text['p1-eth_name_3'])).toBe('');
  expect(plain(result.text['p1-eth_value_3'])).toBe('');
  expect(result.hidden).toContain('p1-eth_group_3_icon');
  expect(value.data.eth_value_3).toBe(7);
});

test('preserves original slot colors when an incomplete ethnic pair is omitted from the donut', () => {
  const palette = ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666'];
  const chart = { id: 'p1-ethnic_groups_chart', canonicalId: 'p1-ethnic_groups_chart', name: 'ethnic_groups_chart',
    kind: 'chart', box: [0, 0, 250, 160], chart: { kind: 'doughnut', series: [{ points: palette }] } };
  const source = { categories: ['A', 'B', 'D', 'E', 'F'], sourceIndices: [1, 2, 4, 5, 6],
    series: [{ values: [.3, .2, .2, .1, .13] }] };
  const result = prepareTemplateContent(country({}), { charts: { 'p1-ethnic_groups_chart': source } }, layout([chart]));
  const prepared = result.pageOverrides[1].charts['p1-ethnic_groups_chart'];
  expect(prepared.series[0].points).toEqual(['#111111', '#222222', '#444444', '#555555', '#666666']);
  expect(prepared.series[0].values).toEqual([.3, .2, .2, .1, .13]);
  expect(prepared.series[0].labels.showPercent).toBe(false);
  expect(prepared.series[0].labels.showVal).toBe(false);
});
