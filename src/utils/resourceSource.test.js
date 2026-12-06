import { resourceSource } from './resourceSource';
const source = { name: 'top_com_source', box: [20, 50, 106, 19.39], text: { pad: [9.6, 4.8, 9.6, 4.8], anchor: 'flex-start' } };
const data = { resources_rank_scope: 'world', resources_source: 'World Mining Data', resources_source_url: 'https://example.test/wmd' };
const chart = { box: [20, 0, 302, 50] };
const text = (value) => Array.isArray(value) ? value.map(text).join('') : typeof value === 'object' ? text(value.runs || value.t) : String(value || '');
test('fits the full resources caption at the authored size and keeps its source link', () => {
  const value = [[{ t: 'Источник: World Mining Data 2026. Добыча за 2024 г.', i: true }]];
  const before = JSON.stringify({ source, data, value, chart });
  const result = resourceSource(source, value, data, chart);
  expect(text(result.value)).toBe(text(value));
  expect(result.value[0].find(run => run.href)).toEqual({ t: 'World Mining Data', i: true, href: data.resources_source_url });
  expect(result.box).toEqual([20, 50, 302, 19.39]);
  expect(result.style).toEqual({ pad: source.text.pad, wrap: true, anchor: 'flex-start', preserveSize: true });
  expect(JSON.stringify({ source, data, value, chart })).toBe(before);
});
test('keeps missing resource data blank of sample citations and preserves supplied links', () => {
  const value = [['Нет исходных данных о мировой добыче для выбранной страны.']];
  expect(resourceSource(source, value, data, chart).value).toEqual(value);
  const linked = [[{ t: 'World Mining Data', href: 'https://original.test/' }]];
  expect(resourceSource(source, linked, data, chart).value).toEqual(linked);
  expect(resourceSource({ ...source, name: 'other_source' }, value, data, chart)).toBeNull();
  expect(resourceSource(source, value, {}, chart)).toBeNull();
});
