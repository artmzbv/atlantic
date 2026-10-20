import bindings from '../data/bindings';
import { buildContent } from './content';
import { DIRECTION_MAX, missingBlocks } from './slideContent';
import {
  chartItem, missingCharts, resolveSlide, spanRows,
} from './slideRows';
import {
  directionsOrigin, readCharts, readDirections, readMap,
} from './slideChoice';

// Готовность слайда страны — для списка стран во вкладке «Слайд» (у
// дашборда своя мера, utils/coverage.js). Места слайда: три темы справа
// и по две половины в каждом ряду графиков (широкий график занимает обе).
// Процент — доля занятых мест. Готов (100% и галочка) только слайд, где
// все места заняты и темы выбраны вручную: предвыбор по проектам страны —
// ещё не решение, такой слайд остаётся на 99%. Подпись под строкой страны:
// откуда темы и сколько их (status), затем пустые места рядов (gaps).
const PLACES = DIRECTION_MAX * 3;

// Каких блоков у страны нет по данным — от выбора не зависит, считается
// один раз за сессию.
const missingOf = new Map();
const missingFor = (country) => {
  if (!missingOf.has(country.code)) {
    const source = { ...country, ...buildContent(country, bindings) };
    missingOf.set(country.code, new Set([...missingBlocks(source), ...missingCharts(source)]));
  }
  return missingOf.get(country.code);
};

// номера рядов: «ряду 2» или «рядах 1, 3»
const rowList = (numbers, one, many) => (numbers.length === 1
  ? `${one} ${numbers[0]}`
  : `${many} ${numbers.join(', ')}`);

const themeStatus = (count, origin) => {
  if (!count) return 'нет тем';
  const label = origin === 'chosen' ? 'выбрано тем' : 'предвыбор тем';
  return count === DIRECTION_MAX
    ? (origin === 'chosen' ? 'темы выбраны' : 'предвыбор тем')
    : `${label}: ${count} из ${DIRECTION_MAX}`;
};

// Сколько половин ряда занято: широкий график — обе.
const rowFill = (row) => {
  const head = chartItem(row.keys[0]);
  return head && head.width === 'full' ? 2 : row.keys.filter(Boolean).length;
};

export const slideStats = (countries) => countries
  .map((country) => {
    const directions = readDirections(country.code);
    // ряды и графики на месте карты — как на самом слайде
    const { rows, left } = resolveSlide(
      directions, readCharts(country.code), readMap(country.code), missingFor(country)
    );
    const origin = directionsOrigin(country.code);
    let filled = directions.length;
    const halfRows = [];
    const emptyRows = [];
    rows.forEach((row, index) => {
      const halves = rowFill(row);
      filled += halves;
      if (halves === 0) emptyRows.push(index + 1);
      else if (halves === 1) halfRows.push(index + 1);
    });
    const gaps = [];
    if (halfRows.length) gaps.push(rowList(halfRows, 'пустая половина в ряду', 'пустые половины в рядах'));
    if (emptyRows.length) gaps.push(rowList(emptyRows, 'пустой ряд', 'пустые ряды'));
    // графики вместо карты — места слева тоже места слайда: пустое место
    // там — пустая колонка в выгрузке
    let total = PLACES;
    if (left) {
      // место слева под блоком на три колонки («Цифровая экономика») —
      // не место: его занимает сам блок
      const spanned = spanRows(rows);
      total += left.length - spanned.size;
      filled += left.filter(Boolean).length;
      const emptyLeft = left.map((key, index) => (key || spanned.has(index) ? null : index + 1))
        .filter(Boolean);
      if (emptyLeft.length) {
        gaps.push(emptyLeft.length === 1
          ? 'пустое место вместо карты'
          : `пустые места вместо карты: ${emptyLeft.length}`);
      }
    }
    const complete = filled === total && origin === 'chosen';
    return {
      code: country.code,
      name: country.name,
      status: themeStatus(directions.length, origin),
      filled,
      total,
      gaps,
      percent: complete ? 100 : Math.min(99, Math.round((100 * filled) / total)),
      complete,
    };
  })
  .sort((a, b) => (b.percent - a.percent) || a.name.localeCompare(b.name, 'ru'));
