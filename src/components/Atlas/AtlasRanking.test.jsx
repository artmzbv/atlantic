import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AtlasRanking from './AtlasRanking';

const countries = [
  { code: 'KEN', name: 'Кения', text: { 'p1-pop': [['2 556']], 'p1-gdp_n': [['10']] } },
  { code: 'NGA', name: 'Нигерия', text: { 'p1-pop': [['238']], 'p1-gdp_n': [['291']] } },
  { code: 'TST', name: 'Без данных', text: {} },
  { code: 'ZAF', name: 'ЮАР', text: { 'p1-pop': [['0']], 'p1-gdp_n': [['0']] } },
];
const render = metric => {
  const page = document.createElement('div');
  page.innerHTML = renderToStaticMarkup(<AtlasRanking countries={countries} metric={metric} />);
  return page;
};

test('ranking uses the selected indicator, keeps missing countries last and retains zero and authored formatting', () => {
  const population = render('population');
  const links = page => [...page.querySelectorAll('tbody a')].map(link => link.textContent);
  expect(links(population)).toEqual(['Кения', 'Нигерия', 'ЮАР', 'Без данных']);
  expect(population.querySelector('.atlas-ranking__value').textContent).toBe('2 556');
  expect(population.querySelector('tbody a').getAttribute('href')).toBe('#/atlas/KEN');
  expect(links(render('gdp'))).toEqual(['Нигерия', 'Кения', 'ЮАР', 'Без данных']);
});
