import { countriesCsv, countryMetric, filterCountries, numericText, sortedCountries } from './atlasData';
import geography from '../data/atlas/geography.json';
import countryList from '../data/countries/list.json';
import rivers from '../data/atlas/rivers.json';

const country = (code, name, value) => ({ code, name, text: { 'p1-pop': [[value]] } });

test('the base river network comes from the supplied shapefile and contains valid geographic lines', () => {
  expect(rivers.source).toBe('ne_10m_rivers_lake_centerlines.shp');
  expect(rivers.crs).toBe('EPSG:4326');
  expect(rivers.features.length).toBeGreaterThan(0);
  expect(new Set(rivers.features.map(feature => feature.id)).size).toBe(rivers.features.length);
  rivers.features.forEach(feature => {
    expect(['LineString', 'MultiLineString']).toContain(feature.geometry.type);
    const lines = feature.geometry.type === 'LineString' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    lines.forEach(line => {
      expect(line.length).toBeGreaterThanOrEqual(2);
      expect(line.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && x >= -26 && x <= 64 && y >= -36 && y <= 38)).toBe(true);
    });
  });
});

test('the imported map has one valid boundary for every dashboard country', () => {
  expect(geography.source).toBe('Map_world_named.gpkg');
  expect(geography.features.map(item => item.code).sort()).toEqual(countryList.map(item => item.code).sort());
  geography.features.forEach(item => {
    expect(item.region).toBeTruthy();
    expect(item.center.every(Number.isFinite)).toBe(true);
    const polygons = item.geometry.type === 'MultiPolygon' ? item.geometry.coordinates : [item.geometry.coordinates];
    expect(polygons.length).toBeGreaterThan(0);
    polygons.forEach(polygon => polygon.forEach(ring => {
      expect(ring.length).toBeGreaterThanOrEqual(4);
      expect(ring[0]).toEqual(ring[ring.length - 1]);
      expect(ring.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90)).toBe(true);
    }));
  });
});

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
