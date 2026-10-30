import countries from '../data/countries/list.json';
import { CHART_DEFINITIONS, chartNumber, countryCharts, hasChartValues, seriesNumber } from './atlasCharts';
import { TOPICS } from './atlasData';
import kenya from '../data/countries/KEN.json';
import nigeria from '../data/countries/NGA.json';
import gambia from '../data/countries/GMB.json';
import libya from '../data/countries/LBY.json';
import equatorialGuinea from '../data/countries/GNQ.json';

test('every filled, visible chart in all 54 countries has a definition and appears exactly once', () => {
  const defined = new Set(CHART_DEFINITIONS.map(item => item.id));
  const topics = new Set(TOPICS.map(item => item.key));
  countries.forEach(({ code }) => {
    const country = require(`../data/countries/${code}.json`);
    const expected = Object.keys(country.charts).filter(id => !(country.hidden || []).includes(id) && hasChartValues(country.charts[id]));
    const charts = countryCharts({ ...country, code });
    expect(charts.map(chart => chart.id).sort()).toEqual(expected.sort());
    charts.forEach(chart => {
      expect(defined.has(chart.id)).toBe(true);
      expect(topics.has(chart.topic)).toBe(true);
      expect(['bar', 'line', 'pie', 'doughnut', 'treemap']).toContain(chart.kind);
    });
  });
});

test('GDP retains every source and every observation, including gaps', () => {
  const chart = countryCharts(kenya).find(item => item.id === 'p1-gdp_chart');
  expect(chart.series).toHaveLength(3);
  kenya.charts['p1-gdp_chart'].series.forEach((series, i) => {
    expect(chart.series[i].values).toEqual(series.values);
  });
  expect(chart.source).toContain('АБР');
  expect(chart.source).toContain('МВФ');
});

test('population keeps age on its own axis and converts only people from thousands to millions', () => {
  const chart = countryCharts(kenya).find(item => item.id === 'p2-pop_chart');
  expect(chart.series[0].values[0]).toBe(kenya.charts['p2-pop_chart'].series[0].values[0] / 1000);
  expect(chart.series[3].secondary).toBe(true);
  expect(chart.series[3].values).toEqual(kenya.charts['p2-pop_chart'].series[3].values);
});

test('individual country alternatives retain their chart types, labels and units', () => {
  expect(countryCharts(gambia).find(item => item.id === 'p1-rem_chart').kind).toBe('doughnut');
  const reserves = countryCharts(libya).find(item => item.id === 'p1-Chart 3596');
  expect(reserves.series[1].secondary).toBe(true);
  const food = countryCharts(equatorialGuinea).filter(item => item.topic === 'food');
  expect(food.map(item => item.id)).toContain('p2-rem_chart_alt_equatorial_guinea');
  expect(food.find(item => item.id === 'p2-rem_chart_alt_equatorial_guinea').title).toContain('странам');
});

test('agriculture labels and trade totals come from the selected country', () => {
  const charts = countryCharts(nigeria);
  const agro = charts.find(item => item.id === 'p1-agro_chart');
  expect(agro.rows[8].group).toEqual({ key: 4, name: 'Маниока' });
  expect(agro.rows[9].group).toEqual(agro.rows[8].group);
  expect(agro.rows[8].category).toBe('Ресурсы');
  expect(agro.rows[9].category).toBe('Использование');
  const imports = charts.find(item => item.id === 'p1-import_chart');
  expect(imports.rows[9].label).toBe('Нефтепродукты, газ');
  expect(imports.extras[0].values[9]).toBe('15574');
  expect(imports.rows[0].label).toBe('Прочее');
  expect(imports.extras[0].values[0]).toBe('2341');
});

test('agriculture groups each pair without dropping or changing any country values', () => {
  countries.forEach(({ code }) => {
    const country = require(`../data/countries/${code}.json`);
    const atlas = countryCharts({ ...country, code }).find(chart => chart.id === 'p1-agro_chart');
    if (!atlas) return;
    const original = country.charts['p1-agro_chart'];
    expect(atlas.series.map(series => series.values)).toEqual(original.series.map(series => series.values));
    expect(atlas.categories).toEqual(original.categories);
    for (let i = 0; i < atlas.rows.length; i += 2) {
      expect(atlas.rows[i].group).toEqual(atlas.rows[i + 1].group);
      expect(atlas.rows[i].category).toBe('Ресурсы');
      expect(atlas.rows[i + 1].category).toBe('Использование');
    }
  });
});

test('individual number formats and a full percentage scale are preserved', () => {
  const charts = countryCharts(kenya);
  const series = charts.find(item => item.id === 'p2-imp_ru_chart').series[0];
  expect(seriesNumber(series, series.values[0], 0)).toBe('0,01');
  expect(seriesNumber(series, series.values[8], 8)).toBe('506');
  expect(charts.find(item => item.id === 'p1-export_chart').fullPercent).toBe(true);
  const population = charts.find(item => item.id === 'p2-pop_chart').series[0];
  expect(seriesNumber(population, population.values[0], 0)).toBe('14');
});

test('null is missing, zero is a valid observation, and an absent chart never falls back to the template', () => {
  expect(hasChartValues({ series: [{ values: [null] }] })).toBe(false);
  expect(hasChartValues({ series: [{ values: [0] }] })).toBe(true);
  expect(countryCharts({ code: 'KEN', charts: {} })).toEqual([]);
  expect(countryCharts({ ...kenya, hidden: [...kenya.hidden, 'p1-gdp_chart'] }).some(item => item.id === 'p1-gdp_chart')).toBe(false);
  expect(chartNumber(2556, '#,##0').replace(/\u00a0/g, ' ')).toBe('2 556');
  expect(chartNumber(0, '0%')).toBe('0%');
  expect(chartNumber(0.125, '0.0%')).toBe('12,5%');
  expect(chartNumber(null)).toBe('Нет данных');
});
