// Выбор на слайде: направления правой колонки и правки рядов графиков.
//
// Приоритет источников: браузер → файл проекта
// (src/data/slide/choice.json) → предвыбор. Браузер первый: правки,
// сделанные здесь, видны сразу и переживают перезагрузку. Дев-сервер
// записывает каждое изменение и в файл проекта (src/setupProxy.js), так что
// выбор не пропадает при очистке браузера, одинаков в другом браузере и
// уезжает вместе с проектом. В адресной строке выбора нет — она короткая
// (route.js).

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

// Выбор страны — в файл проекта через дев-сервер. Запросы идут по одному,
// в порядке правок: иначе быстрая вторая правка могла бы лечь в файл
// раньше первой. У собранной версии сервера нет — запрос не проходит,
// и выбор остаётся в браузере.
const SAVE_URL = '/__slide-choice';
let saving = Promise.resolve();
const toProject = (code, part) => {
  if (process.env.NODE_ENV !== 'development' || typeof fetch !== 'function') return;
  const body = JSON.stringify({ code, ...part });
  saving = saving
    .then(() => fetch(SAVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }))
    .catch(() => {});
};

// Направления правой колонки; последним идёт предвыбор из разметки
// проектов страны. Незнакомые названия (переименованные в справочнике)
// отбрасываются — иначе ряды графиков сдвигались бы относительно правой
// колонки; повторы тоже (два ряда на одно направление); направлений не
// больше трёх.
const directionsFrom = (code) => {
  const stored = fromStorage(DIRECTIONS, code);
  if (Array.isArray(stored)) return stored;
  const file = (saved.directions || {})[code];
  if (Array.isArray(file) && file.length) return file;
  return (suggested.countries || {})[code] || [];
};

export const readDirections = (code) => directionsFrom(code)
  .filter((title, index, list) => isDirection(title) && list.indexOf(title) === index)
  .slice(0, DIRECTION_MAX);

export const writeDirections = (code, list) => {
  toStorage(DIRECTIONS, code, list);
  toProject(code, { directions: list });
};

// Правки рядов графиков: { «суб-направление»: [ключи графиков] }. Ряд без
// правки берёт графики по умолчанию из привязки к направлению. Битые
// значения (не массивы) отбрасываются.
const chartsOnly = (value) => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).filter(([, keys]) => Array.isArray(keys)))
  : null);

export const readCharts = (code) => chartsOnly(fromStorage(CHARTS, code))
  || chartsOnly((saved.charts || {})[code])
  || {};

export const writeCharts = (code, overrides) => {
  toStorage(CHARTS, code, overrides);
  toProject(code, { charts: overrides });
};

// Старая ссылка ?view=slide&country=KEN&dirs=…&charts=…: выбор из неё
// переносится в браузер, чтобы открылся ровно тот слайд.
export const adoptLegacyLink = (params) => {
  const code = (params.get('country') || '').toUpperCase();
  if (!code) return;
  if (params.get('dirs')) writeDirections(code, params.get('dirs').split('|').filter(Boolean));
  if (params.get('charts')) {
    try {
      const overrides = chartsOnly(JSON.parse(params.get('charts')));
      if (overrides) writeCharts(code, overrides);
    } catch (error) {
      // битый хвост старой ссылки — просто не переносим
    }
  }
};
