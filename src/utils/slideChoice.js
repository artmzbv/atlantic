// Выбор на слайде: направления правой колонки, правки рядов графиков и
// графики вместо карты в левой колонке.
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
import {
  DIRECTION_MAX, ROW_LINES, directionOf, toDirections,
} from './slideContent';

// Дев-сервер переписывает choice.json при каждом выборе. Без этого
// webpack заново выполнял бы этот модуль и все экраны, что его берут:
// у них перезапускались эффекты (сбрасывались таймеры, «Отменить» в
// таблице тем висело вечно), а старая очередь записи могла отправить
// устаревший выбор. Данные файла при этом обновляются и так.
if (module.hot) module.hot.accept('../data/slide/choice.json');

const DIRECTIONS = 'slide-directions';
const CHARTS = 'slide-charts';
const MAP = 'slide-map';

// Сброс выбора в браузере. Когда выбор пересчитан целиком (новый предвыбор
// тем по всем странам), в файле выбора меняется метка reset: браузер,
// видевший прежнюю метку, забывает свои темы и правки рядов — иначе они
// перекрывали бы новый предвыбор. Выбранное в браузере и так лежит в файле
// (дев-сервер пишет каждую правку), так что ничего не теряется.
const RESET = 'slide-choice-reset';
(() => {
  const mark = saved.reset;
  if (!mark) return;
  try {
    if (window.localStorage.getItem(RESET) === mark) return;
    window.localStorage.removeItem(DIRECTIONS);
    window.localStorage.removeItem(CHARTS);
    window.localStorage.removeItem(MAP);
    window.localStorage.setItem(RESET, mark);
  } catch (error) {
    // хранилище недоступно — сбрасывать нечего
  }
})();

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

// Выбор страны — в файл проекта через дев-сервер. Запросы идут по одному;
// пока очередь занята, новая правка того же поля страны заменяет старую —
// уходит последнее состояние, и проект пересобирается реже. Сбой записи
// (на Windows файл бывает занят пересборкой или антивирусом) повторяется
// с паузой. У собранной версии сервера нет, у дев-сервера до перезапуска —
// маршрута (404): тогда выбор остаётся в браузере.
const SAVE_URL = '/__slide-choice';
const SAVE_TRIES = 4;
const FINAL = new Set([400, 403, 404, 413]);
const queued = new Map();     // «код|поле» → тело запроса
let flushing = false;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const send = async (body) => {
  try {
    const response = await fetch(SAVE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.ok || FINAL.has(response.status);
  } catch (error) {
    return false;
  }
};

const flush = async () => {
  if (flushing) return;
  flushing = true;
  while (queued.size) {
    const [key, body] = queued.entries().next().value;
    queued.delete(key);
    for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop
      if (attempt) await wait(300 * attempt);
      if (queued.has(key)) break;          // пока ждали, пришла правка новее
      // eslint-disable-next-line no-await-in-loop
      if (await send(body)) break;
    }
  }
  flushing = false;
};

const toProject = (code, part) => {
  if (process.env.NODE_ENV !== 'development' || typeof fetch !== 'function') return;
  const key = `${code}|${Object.keys(part)[0]}`;
  queued.delete(key);
  queued.set(key, { code, ...part });
  flush();
};

// Об изменении выбора узнают все, кто его показывает: слайд страны
// (SlidePicker) и таблица «Темы стран» в шапке (CountryThemes) — выбор
// можно поменять и там, и там.
export const CHOICE_EVENT = 'slide-choice';
const announce = (code) => {
  try {
    window.dispatchEvent(new CustomEvent(CHOICE_EVENT, { detail: { code } }));
  } catch (error) {
    // без окна (тесты) и слушать некому
  }
};

// Направления правой колонки; последним идёт предвыбор из разметки
// проектов страны. Незнакомые названия (переименованные в справочнике)
// отбрасываются — иначе ряды графиков сдвигались бы относительно правой
// колонки; повторы тоже (два ряда на одно направление); направлений не
// больше трёх.
// Метка в браузере «по предвыбору» (BACK): страну вернули к предвыбору,
// и она сильнее файла выбора, пока дев-сервер не убрал страну оттуда.
const BACK = { suggested: true };
const isBack = (value) => Boolean(value && !Array.isArray(value) && value.suggested);

const directionsFrom = (code) => {
  const stored = fromStorage(DIRECTIONS, code);
  if (Array.isArray(stored)) return stored;
  // пустой список в файле — тоже выбор: все темы убрали нарочно
  const file = (saved.directions || {})[code];
  if (Array.isArray(file) && !isBack(stored)) return file;
  return (suggested.countries || {})[code] || [];
};

// старый выбор суб-направлениями встаёт их направлениями
export const readDirections = (code) => toDirections(directionsFrom(code)).slice(0, DIRECTION_MAX);

// Откуда направления страны: выбраны (в браузере или в файле выбора),
// предвыбор по её проектам или ничего.
export const directionsOrigin = (code) => {
  const stored = fromStorage(DIRECTIONS, code);
  if (Array.isArray(stored)) return 'chosen';
  const file = (saved.directions || {})[code];
  if (Array.isArray(file) && !isBack(stored)) return 'chosen';
  return ((suggested.countries || {})[code] || []).length ? 'suggested' : 'none';
};

export const writeDirections = (code, list) => {
  toStorage(DIRECTIONS, code, list);
  toProject(code, { directions: list });
  announce(code);
};

// Вернуть страну к предвыбору: в браузере — метка BACK, из файла выбора
// страну убирает дев-сервер (directions: null).
export const clearDirections = (code) => {
  toStorage(DIRECTIONS, code, BACK);
  toProject(code, { directions: null });
  announce(code);
};

// Правки рядов графиков: { «направление»: [ключи графиков] }. Ряд без
// правки берёт графики по умолчанию из привязки к направлению. Битые
// значения (не массивы) отбрасываются; старые ключи-суб-направления
// встают своим направлением (первая правка направления главнее).
const chartsOnly = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  Object.entries(value).forEach(([title, keys]) => {
    const key = directionOf(title);
    if (Array.isArray(keys) && !(key in out)) out[key] = keys;
  });
  return out;
};

export const readCharts = (code) => chartsOnly(fromStorage(CHARTS, code))
  || chartsOnly((saved.charts || {})[code])
  || {};

export const writeCharts = (code, overrides) => {
  toStorage(CHARTS, code, overrides);
  toProject(code, { charts: overrides });
  announce(code);
};

// Графики вместо карты (левая колонка слайда, решения автора 2026-10-20):
// места по уровням рядов. По умолчанию у всех стран на месте карты графики,
// подобранные под направления рядов (slideRows.js, resolveSlide). Выбор
// страны — одно из трёх:
//   null  — по умолчанию (подбор под направления);
//   false — карта (вернули карту вручную);
//   [ключ|null, …] — места выбраны вручную, по месту на ряд.
// В браузере «по умолчанию» хранится меткой AUTO: пустое значение уступило
// бы файлу выбора, где у страны ещё ручной выбор.
export const MAP_SLOTS = ROW_LINES.length;
const AUTO = { auto: true };
const mapOnly = (value) => (Array.isArray(value)
  ? Array.from({ length: MAP_SLOTS }, (_, index) => (
    typeof value[index] === 'string' && value[index] ? value[index] : null))
  : null);
const mapChoice = (value) => (value === false ? false : mapOnly(value));

const mapStored = (code) => {
  try {
    return JSON.parse(window.localStorage.getItem(MAP) || '{}')[code];
  } catch (error) {
    return undefined;
  }
};

export const readMap = (code) => {
  const stored = mapStored(code);
  if (stored && stored.auto) return null;
  if (stored !== undefined && stored !== null) return mapChoice(stored);
  const file = (saved.map || {})[code];
  return file === undefined ? null : mapChoice(file);
};

// value — места (массив), false — карта, null — по умолчанию
export const writeMap = (code, value) => {
  const choice = mapChoice(value);
  toStorage(MAP, code, choice === null ? AUTO : choice);
  toProject(code, { map: choice });
  announce(code);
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
