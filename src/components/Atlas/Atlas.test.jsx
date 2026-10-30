import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Atlas from './Atlas';

jest.mock('../../data/countries', () => ({ COUNTRIES: [
  { code: 'KEN', name: 'Кения', text: {}, charts: {}, hidden: [] },
  { code: 'MDG', name: 'Мадагаскар', text: {}, charts: {}, hidden: [] },
] }));
jest.mock('./AtlasCharts', () => () => null);

const render = (countryCode = null) => {
  const node = document.createElement('div');
  node.innerHTML = renderToStaticMarkup(<Atlas countryCode={countryCode} onCountry={() => {}} onBrief={() => {}} />);
  return node;
};

test('home displays country links on the map, without a country profile', () => {
  const page = render();
  expect(page.querySelector('.atlas-map__svg')).not.toBeNull();
  expect(page.querySelector('.atlas-profile')).toBeNull();
  expect(page.querySelector('.atlas-map__country[href="#/atlas/KEN"]')).not.toBeNull();
});

test('a country has its own page, with a way back to the map', () => {
  const page = render('KEN');
  expect(page.querySelector('h1').textContent).toContain('Кения');
  expect(page.querySelector('.atlas-profile')).not.toBeNull();
  expect(page.querySelector('.atlas-map__svg')).toBeNull();
  expect(page.querySelector('.atlas-directory')).toBeNull();
  expect(page.querySelector('.atlas-breadcrumbs__link').getAttribute('href')).toBe('#/atlas');
  expect(page.querySelectorAll('.atlas-intro__indicator')).toHaveLength(9);
  expect(page.querySelector('.atlas-intro').compareDocumentPosition(page.querySelector('.atlas-tabs')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(page.querySelector('.atlas-intro__map').getAttribute('src')).toBe('/africa_map/KEN.png');
});

test('an unknown country never silently shows another country', () => {
  const page = render('XXX');
  expect(page.querySelector('h1').textContent).toBe('Страна не найдена');
  expect(page.querySelector('.atlas-profile')).toBeNull();
});
