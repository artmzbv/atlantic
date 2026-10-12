// Выбор на слайде: направления правой колонки и правки рядов графиков.
//
// Приоритет источников: адрес → файл проекта → черновик в браузере →
// предвыбор. Адрес первый, чтобы ссылкой можно было передать ровно тот
// слайд, который видишь; файл — чтобы выбор уехал вместе с проектом и его
// увидела выгрузка; браузер — чтобы примерять, ничего не сохраняя.

import saved from '../data/slide/choice.json';
import suggested from '../data/slide/directions_suggested.json';
import { DIRECTION_MAX, isDirection } from './slideContent';

const DIRECTIONS = 'slide-directions';
const CHARTS = 'slide-charts';

const fromStorage = (key, code) => {
  try {
    const all = JSON.parse(window.localStorage.getItem(key) || '{}');
    return all[code] === undefined ? null : all[code];
  } catch (error) {
    return null;   // приватный режим или битое хранилище — не беда
  }
};

const toStorage = (key, code, value) => {
  try {
    const all = JSON.parse(window.localStorage.getItem(key) || '{}');
    all[code] = value;
    window.localStorage.setItem(key, JSON.stringify(all));
  } catch (error) {
    // не сохранилось — выбор живёт до перезагрузки, это терпимо
  }
};

const urlFor = (code) => {
  const params = new URLSearchParams(window.location.search);
  return (params.get('country') || '').toUpperCase() === code ? params : null;
};

const toUrl = (code, name, value) => {
  const params = new URLSearchParams(window.location.search);
  params.set('view', 'slide');
  params.set('country', code);
  if (value) params.set(name, value);
  else params.delete(name);
  window.history.replaceState(null, '', `?${params.toString()}`);
};

// Направления правой колонки; последним идёт предвыбор из разметки
// проектов страны. Их не больше трёх: раньше сохранённое четвёртое
// отбрасывается.
const readAll = (code) => {
  const params = urlFor(code);
  if (params && params.get('dirs')) return params.get('dirs').split('|').filter(Boolean);
  const file = (saved.directions || {})[code];
  if (Array.isArray(file) && file.length) return file;
  const stored = fromStorage(DIRECTIONS, code);
  return (Array.isArray(stored) && stored)
    || (suggested.countries || {})[code]
    || [];
};

// незнакомые названия (переименованные в справочнике) отбрасываются:
// иначе ряды графиков сдвигались бы относительно правой колонки
export const readDirections = (code) => readAll(code).filter(isDirection).slice(0, DIRECTION_MAX);

// направления — в адрес, без записи в браузер: ссылка передаёт ровно тот
// слайд, который видишь, даже если направления пришли из файла
export const showDirections = (code, list) => toUrl(code, 'dirs', list.join('|'));

export const writeDirections = (code, list) => {
  toStorage(DIRECTIONS, code, list);
  toUrl(code, 'dirs', list.join('|'));
};

// Правки рядов графиков: { «суб-направление»: [ключи графиков] }. Ряд без
// правки берёт графики по умолчанию из привязки к направлению.
const chartsOnly = (value) => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).filter(([, keys]) => Array.isArray(keys)))
  : null);

export const readCharts = (code) => {
  const params = urlFor(code);
  if (params && params.get('charts')) {
    try {
      return chartsOnly(JSON.parse(params.get('charts'))) || {};
    } catch (error) {
      // битый адрес — дальше по приоритету
    }
  }
  return chartsOnly((saved.charts || {})[code])
    || chartsOnly(fromStorage(CHARTS, code))
    || {};
};

export const writeCharts = (code, overrides) => {
  toStorage(CHARTS, code, overrides);
  // «{}» тоже пишется: явное «без правок» не должно подменяться правками
  // из файла после перезагрузки
  toUrl(code, 'charts', JSON.stringify(overrides));
};

// Весь выбор по странам — для файла src/data/slide/choice.json.
export const choiceFile = (code, directions, charts) => {
  let dirs = {};
  let rows = {};
  try {
    dirs = JSON.parse(window.localStorage.getItem(DIRECTIONS) || '{}');
    rows = JSON.parse(window.localStorage.getItem(CHARTS) || '{}');
  } catch (error) {
    dirs = {};
    rows = {};
  }
  if (directions) dirs[code] = directions;
  if (charts) rows[code] = charts;
  return {
    _comment: 'Выбор на слайде по странам. directions — код страны → суб-направления правой '
      + 'колонки (не больше трёх). charts — код страны → { суб-направление: [ключи графиков ряда '
      + 'из charts.json или slide:…] }, только правки; ряд без правки берёт графики по умолчанию.',
    directions: { ...(saved.directions || {}), ...dirs },
    charts: { ...(saved.charts || {}), ...rows },
  };
};
