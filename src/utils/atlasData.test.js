import { countriesCsv, countryMetric, filterCountries, numericText, sortedCountries } from './atlasData';

const country = (code, name, value) => ({ code, name, text: { 'p1-pop': [[value]] } });

test('keeps authored number spacing and distinguishes zero from missing observations', () => {
  expect(countryMetric(country('KEN', 'Кения', '2\u00a0556'), 'population').display).toBe('2\u00a0556');
  expect(numericText('2\u00a0556')).toBe(2556);
  expect(numericText('0%')).toBe(0);
  expect(numericText('−2,4%')).toBe(-2.4);
  expect(numericText('—')).toBeNull();
  expect(numericText('')).toBeNull();
  expect(numericText('неизвестно')).toBeNull();
});

test('hidden indicators never leak values from the brief', () => {
  const data = { ...country('KEN', 'Кения', '57,5'), hidden: ['p1-pop'] };
  expect(countryMetric(data, 'population').value).toBeNull();
});

test('missing values remain last in both sort directions', () => {
  const list = [country('KEN', 'Кения', '2'), country('MDG', 'Мадагаскар', '—'), country('NGA', 'Нигерия', '10')];
  expect(sortedCountries(list, 'population').map((item) => item.code)).toEqual(['NGA', 'KEN', 'MDG']);
  expect(sortedCountries(list, 'population', false).map((item) => item.code)).toEqual(['KEN', 'NGA', 'MDG']);
});

test('search combines country name or ISO with the selected region', () => {
  const list = [country('KEN', 'Кения', '2'), country('NGA', 'Нигерия', '10')];
  expect(filterCountries(list, 'ken', 'Восточная Африка')).toEqual([list[0]]);
  expect(filterCountries(list, 'нигер', 'Восточная Африка')).toEqual([]);
});

test('CSV includes value, unit, period and preserves literal text safely', () => {
  const csv = countriesCsv([country('KEN', '=test;"name"', '2 556')]);
  expect(csv).toContain('"Значение";"Подпись в брифе";"Единица";"Год";"Источник"');
  expect(csv).toContain('"2556";"2 556";"млн человек";"2025"');
  expect(csv).toContain('"\'=test;""name"""');
});
