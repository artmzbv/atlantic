import { countryIntro } from './atlasIntro';
import kenya from '../data/countries/KEN.json';
import zimbabwe from '../data/countries/ZWE.json';
import southSudan from '../data/countries/SSD.json';
import gambia from '../data/countries/GMB.json';
import { plainText } from './atlasData';

const field = (intro, id) => intro.indicators.find(item => item.id === id);

test('Intro uses all nine brief indicators, authored headline and description', () => {
  const intro = countryIntro({ ...kenya, code: 'KEN', name: 'Кения' });
  expect(intro.title).toBe(plainText(kenya.text['p1-title']));
  expect(intro.description.join(' ')).toBe(plainText(kenya.text['p1-description']));
  expect(intro.indicators.map(item => item.id)).toEqual([
    'gdp_ppp', 'gdp_n', 'pop', 'fert', 'sur', 'gdp_pc_ppp', 'sov_r', 'res', 'tr_b',
  ]);
  expect(field(intro, 'gdp_ppp')).toMatchObject({ value: '404', rank: '7/54' });
  expect(field(intro, 'gdp_pc_ppp').value).toBe('7,0');
  expect(field(intro, 'res')).toMatchObject({ value: '4,0', detail: '2024 г.', hasComment: false });
  expect(field(intro, 'res').label).not.toContain('*');
  expect(field(intro, 'sov_r')).toMatchObject({ value: 'B-', detail: 'Fitch' });
  expect(intro.source).toContain('Всемирный Банк');
});

test('literal нет, zero and authored spacing are retained', () => {
  const intro = countryIntro({ code: 'TST', name: 'Проверка', text: {
    'p1-gdp_ppp': [['2 556']], 'p1-gdp_n': [['0']], 'p1-sov_r': [['нет']],
  } });
  expect(field(intro, 'gdp_ppp').value).toBe('2 556');
  expect(field(intro, 'gdp_n')).toMatchObject({ value: '0', isMissing: false });
  expect(field(intro, 'sov_r')).toMatchObject({ value: 'нет', isMissing: false });
  expect(field(countryIntro({ ...zimbabwe, code: 'ZWE' }), 'sov_r').value).toBe('нет');
});

test('missing and hidden content never inherits example country values', () => {
  const intro = countryIntro({ code: 'TST', name: 'Страна', hidden: ['p1-pop', 'p1-res_comment'], text: {
    'p1-pop': [['123']], 'p1-pop_rank': [['1/54']], 'p1-res': [['1']], 'p1-res_comment': [['Скрыто']],
  } });
  expect(intro.title).toBe('Страна');
  expect(intro.description).toEqual([]);
  expect(field(intro, 'gdp_ppp')).toMatchObject({ value: 'Нет данных', rank: '', isMissing: true });
  expect(field(intro, 'pop')).toMatchObject({ value: 'Нет данных', rank: '', isMissing: true });
  expect(field(intro, 'sov_r').detail).toBe('');
  expect(intro.reserveComment).toBe('');
  expect(field(intro, 'res').hasComment).toBe(false);
});

test('reserve note and marker appear together only for a filled, visible note', () => {
  const country = { code: 'TST', text: { 'p1-res': [['1']], 'p1-res_comment': [['* Примечание']] } };
  expect(countryIntro(country).reserveComment).toBe('* Примечание');
  expect(field(countryIntro(country), 'res').hasComment).toBe(true);
  expect(countryIntro({ ...country, hidden: ['p1-res'] }).reserveComment).toBe('');
  expect(field(countryIntro({ ...country, text: { ...country.text, 'p1-res_comment': [['']] } }), 'res').hasComment).toBe(false);
});

test('country-specific source and sheet variant use their own captions', () => {
  expect(countryIntro({ ...southSudan, code: 'SSD' }).source).toContain('МВФ');
  const intro = countryIntro({ ...gambia, code: 'GMB' });
  expect(intro.indicators.every(item => item.label)).toBe(true);
  expect(intro.title).toContain('ГАМБИЯ:');
});

test('island countries retain their alternative map and all Intro values', () => {
  ['STP', 'COM', 'CPV', 'SYC', 'MUS'].forEach(code => {
    const country = require(`../data/countries/${code}.json`);
    expect(country.hidden).toContain('p1-header_map');
    const intro = countryIntro(country);
    expect(intro.showMap).toBe(true);
    expect(intro.indicators).toHaveLength(9);
    expect(intro.indicators.every(item => !item.isMissing)).toBe(true);
  });
});
