// Ряды графиков слайда.
//
// Средняя колонка слайда — три ряда, по одному на каждое из (не более
// трёх) направлений правой колонки: ряд i стоит напротив направления i,
// его рубрика — название направления. В ряду либо один широкий график, либо два половинных.
// Графики по умолчанию берутся из привязки к направлению (charts.json,
// byDirection): первые подходящие, у которых у страны есть данные и которых
// ещё нет на слайде. Правки хранятся по направлению (а не по номеру ряда):
// поменял направления местами — графики переехали вместе с ними.
//
// Состав ряда — массив по местам: [широкий] или [левая, правая], где
// пустая половина — null ([null, ключ] — график справа, слева пусто).
// Один график стоит на слайде один раз: правки идут по порядку рядов, и
// повтор в нижнем ряду отбрасывается.
//
// График — это блок: либо из шаблона слайда (slide:…, его фигуры уже на
// слайде), либо из дашборда (sheet:…, группы шаблона листа с данными страны,
// вписанные в место ряда). Блок шаблона слайда в своём родном ряду стоит
// ровно на своём месте; в чужом — переносится и, если не влезает, ужимается.

import sheetLayout from '../data/sheet/layout.json';
import slideLayout from '../data/slide/layout.json';
import catalog from '../data/slide/charts.json';
import { sheetOf } from './content';
import { sheetElements } from '../components/Sheet/Sheet';
import {
  COLUMN_TOP, COLUMN_X, ROW_LINES, borrowedRubric, directionOf, slideSheet,
} from './slideContent';
import { measure, textHeight } from './slideFit';
import {
  chartLabel, directionLabel, sectionLabel, slideLanguage,
} from './slideLang';

// Блоки шаблона слайда — в слайдовом оформлении (кегли, поля, легенды
// под слайд). Три стоят в рядах образца во всю ширину (home — родной ряд:
// там блок стоит ровно на своём месте), остальные лежат за правым краем
// слайда и встают на место ряда. Состав блока:
//   group — именованная группа образца;
//   home  — у блока на слайде без группы: всё, что в его ряду средней
//           колонки (линии рядов не в счёт);
//   outer — образец в безымянной группе («Group 476» у образования):
//           все фигуры той группы, где стоит его заголовок (anchor);
//   names — отдельные фигуры вне группы; у повторяющегося имени берётся
//           ближайший к блоку экземпляр (рубрика «Продовольствие и вода»
//           есть и у агро на слайде, и у еды за краем).
// anchor — заголовок блока: на месте ряда он встаёт в левый верхний угол,
// как заголовки блоков в шаблоне. side — половина ряда, на которую блок
// встаёт по умолчанию. alignWith — блок без своей рубрики (вода) стоит
// заголовком на уровне подзаголовка соседа, под общей рубрикой.
// replaces — блок дашборда, место которого блок шаблона занимает в списке
// графиков и в сохранённом выборе. block — блок в смысле наличия данных
// у страны (missingBlocks).
export const SLIDE_ITEMS = [
  {
    key: 'slide:roads',
    title: 'Автодороги',
    width: 'half',
    side: 0,
    group: 'roads',
    anchor: 'roads_title',
    block: 'roads',
    replaces: 'sheet:roads',
  },
  {
    key: 'slide:rails',
    title: 'Железные дороги',
    width: 'half',
    side: 1,
    group: 'rails',
    anchor: 'rail_title',
    block: 'rails',
    replaces: 'sheet:rails',
  },
  {
    key: 'slide:food',
    title: 'Продовольствие',
    width: 'half',
    side: 0,
    group: 'food',
    // рубрика «Продовольствие и вода» стоит над блоком вне его группы
    names: ['title_food_water'],
    anchor: 'title_food_water',
    block: 'food',
    replaces: 'sheet:food',
    // без данных ФАО у страны встаёт её блок из шаблона слайда (alts),
    // а если его нет — её альтернатива с дашборда (fallbackOf)
    alts: ['slide:food_alt_gnq'],
  },
  {
    // Продовольствие Экваториальной Гвинеи в слайдовом оформлении
    // (2026-10-20): импорт продовольствия по странам и по товарам, как
    // food_alt_equatorial_guinea на дашборде. В списке графиков не стоит —
    // встаёт вместо «Продовольствия», когда у страны нет данных ФАО.
    key: 'slide:food_alt_gnq',
    title: 'Продовольствие',
    width: 'half',
    side: 0,
    group: 'food_alt_equatorial_guinea',
    anchor: 'food_title_alt_equatorial_guinea',
    block: 'food_alt_gnq',
  },
  {
    key: 'slide:water',
    title: 'Доступ к воде',
    width: 'half',
    side: 1,
    group: 'water',
    anchor: 'water_title',
    alignWith: { key: 'slide:food', name: 'food_title' },
    block: 'water',
    replaces: 'sheet:water',
  },
  {
    key: 'slide:edu',
    title: 'Образование',
    width: 'half',
    side: 0,
    outer: true,
    anchor: 'edu_title',
    block: 'edu',
    replaces: 'sheet:edu',
  },
  {
    key: 'slide:pop',
    title: 'Население',
    width: 'half',
    side: 1,
    group: 'pop',
    anchor: 'pop_title',
    block: 'pop',
    replaces: 'sheet:pop',
  },
  {
    key: 'slide:digit',
    title: 'Цифровая экономика',
    width: 'full',
    group: 'digit',
    // запасная плитка «Активные пользователи соц. сетей» лежит над блоком
    // и встаёт на место плитки с показателем старше 2020 г. (digitTiles)
    alt: 'metrics_23',
    anchor: 'digital_title',
    block: 'digit',
    replaces: 'sheet:digital',
  },
  {
    // Финансы и темпы роста ВВП в слайдовом оформлении (2026-10-20):
    // блоки шаблона слайда вместо блоков дашборда; в шаблоне «Финансы»
    // слева, «ВВП» справа.
    key: 'slide:debt',
    title: 'Финансы: внешний долг',
    width: 'half',
    side: 0,
    group: 'debt',
    anchor: 'debt_title',
    block: 'debt',
    replaces: 'sheet:debt',
  },
  {
    key: 'slide:gdp',
    title: 'Темпы роста ВВП',
    width: 'half',
    side: 1,
    group: 'gdp',
    anchor: 'gdp_title',
    block: 'gdp',
    replaces: 'sheet:gdp',
  },
  {
    // Туризм в слайдовом оформлении (2026-10-19). Блок дашборда не
    // заменяет: у восьми стран (Либерия, Джибути…) на дашборде свои
    // альтернативы туризма, шаблон слайда их не покрывает — у них блока
    // шаблона нет (missingBlocks), и ряд берёт блок дашборда. same — на
    // слайде стоит один из них.
    key: 'slide:tourism',
    title: 'Туризм',
    width: 'full',
    group: 'tourism',
    anchor: 'tourism_title',
    block: 'tourism',
    same: 'sheet:tourism',
    place: { section: 'Туризм', before: 'sheet:tourism' },
  },
  {
    key: 'slide:top_com',
    title: 'Добывающий сектор',
    width: 'full',
    home: { row: 0, part: 0 },
    anchor: 'top_com_subtitle',
    block: 'top_com',
    replaces: 'sheet:top_com',
    // половинный вариант дашборда — тот же блок: на слайде один из них
    same: 'sheet:top_com',
  },
  {
    key: 'slide:agro',
    title: 'Сельское хозяйство',
    width: 'full',
    home: { row: 1, part: 0 },
    anchor: 'title_food_water',
    block: 'agro',
    replaces: 'sheet:agro',
    // половинный вариант — тот же блок: на слайде один из них (решение
    // автора, 2026-10-20)
    same: 'sheet:agro',
  },
  {
    // Добывающий сектор на половину ряда в слайдовом оформлении (шаблон
    // автора, 2026-10-20): тот же график долей мировой добычи, по ширине —
    // под место вместо карты. Встаёт вместо половинного блока дашборда.
    key: 'slide:top_com_half',
    title: 'Добывающий сектор',
    width: 'half',
    group: 'top_com_chart_half',
    anchor: 'top_com_subtitle',
    block: 'top_com',
    replaces: 'sheet:top_com_half',
    same: 'sheet:top_com',
  },
  {
    // Сельское хозяйство на половину ряда в слайдовом оформлении (шаблон
    // автора, 2026-10-20): как на дашборде — культуры подписями слева,
    // пары «Ресурсы / Использование»; по ширине — под место вместо карты.
    // Встаёт вместо половинного блока дашборда.
    key: 'slide:agro_half',
    title: 'Сельское хозяйство',
    width: 'half',
    group: 'agro',
    anchor: 'agro_title',
    block: 'agro',
    replaces: 'sheet:agro_half',
    same: 'sheet:agro',
  },
  {
    // Здравоохранение в слайдовом оформлении (шаблон автора, 2026-10-20):
    // шесть плиток в две колонки, по ширине — под место вместо карты.
    // Встаёт вместо половинного блока дашборда.
    key: 'slide:health',
    title: 'Здравоохранение',
    width: 'half',
    group: 'health',
    anchor: 'health_title',
    block: 'health',
    replaces: 'sheet:health_half',
    same: 'sheet:health',
  },
  {
    key: 'slide:energy',
    title: 'Энергетика',
    width: 'full',
    home: { row: 2, part: 0 },
    // запасная плитка «Готовят на загрязняющем топливе» лежит под слайдом
    // и встаёт на место пустой плитки (slideContent.js, energyTiles)
    alt: 'metrics_el_alt',
    anchor: 'energy_title',
    block: 'energy',
    replaces: 'sheet:energy_tiles',
  },
];

const nameOf = (id) => id.slice(id.indexOf('-') + 1);
// имя фигуры без номера тёзки: p1-food_info#2 → food_info
const baseName = (id) => nameOf(id).replace(/#\d+$/, '');

const union = (boxes) => {
  const x = Math.min(...boxes.map((box) => box[0]));
  const y = Math.min(...boxes.map((box) => box[1]));
  const right = Math.max(...boxes.map((box) => box[0] + box[2]));
  const bottom = Math.max(...boxes.map((box) => box[1] + box[3]));
  return [x, y, right - x, bottom - y];
};

// расстояние между рамками (0 — касаются или пересекаются)
const gap = (a, b) => {
  const dx = Math.max(0, a[0] - (b[0] + b[2]), b[0] - (a[0] + a[2]));
  const dy = Math.max(0, a[1] - (b[1] + b[3]), b[1] - (a[1] + a[3]));
  return Math.hypot(dx, dy);
};

// Ряд средней колонки между линиями (px слайда).
const rowRegion = (index) => {
  const top = index ? ROW_LINES[index - 1] : COLUMN_TOP;
  return [COLUMN_X[0], top, COLUMN_X[1] - COLUMN_X[0], ROW_LINES[index] - top];
};
const centerIn = ([x, y, w, h], [rx, ry, rw, rh]) => x + w / 2 > rx && x + w / 2 < rx + rw
  && y + h / 2 > ry + 1 && y + h / 2 < ry + rh - 1;
// линии рядов во всю колонку — рамка слайда, а не часть блока
const isRowLine = (element) => element.kind === 'line' && element.box[2] > 400;

// фигуры блока шаблона слайда
export const slideMembers = (item) => {
  const { elements } = slideSheet();
  const picked = new Map();
  const add = (element) => picked.set(element.id, element);
  if (item.group) {
    elements.filter((element) => (element.groupPath || []).includes(item.group)).forEach(add);
  }
  if (item.home && !item.group) {
    const region = rowRegion(item.home.row);
    elements.filter((element) => !isRowLine(element) && centerIn(element.box, region)).forEach(add);
  }
  if (item.alt) {
    elements.filter((element) => (element.groupPath || []).includes(item.alt)).forEach(add);
  }
  if (item.outer && item.anchor) {
    const anchor = elements.find((element) => baseName(element.id) === item.anchor
      && element.outerGroup);
    if (anchor) {
      elements.filter((element) => element.outerGroup === anchor.outerGroup).forEach(add);
    }
  }
  (item.names || []).forEach((name) => {
    const candidates = elements.filter((element) => baseName(element.id) === name);
    if (!candidates.length) return;
    const near = picked.size ? union([...picked.values()].map((element) => element.box)) : null;
    const best = near
      ? candidates.reduce((a, b) => (gap(b.box, near) < gap(a.box, near) ? b : a))
      : candidates[0];
    add(best);
  });
  return [...picked.keys()];
};

const SLIDE_MEMBERS = new Map(SLIDE_ITEMS.map((item) => [item.key, slideMembers(item)]));
export const allSlideMembers = () => new Set([...SLIDE_MEMBERS.values()].flat());

// Заголовок блока (anchor) среди его фигур: по нему блок встаёт на место.
const anchorOf = (item, name = item.anchor) => {
  const members = new Set(SLIDE_MEMBERS.get(item.key) || []);
  return slideSheet().elements.find((element) => members.has(element.id)
    && baseName(element.id) === name) || null;
};

// Ряды шаблона слайда: место под графики (px слайда) — от заголовка блока,
// который стоит в этом ряду в шаблоне, до линии под рядом (ROW_LINES в
// slideContent.js). Заголовки рядов в шаблоне стоят на разном расстоянии
// от своей линии, поэтому верх — по заголовку.
const ROW_TOPS = [108.8, 295.9, 484.6];
export const ROWS = ROW_LINES.map((line, index) => {
  const item = SLIDE_ITEMS.find((other) => other.home && other.home.row === index);
  const anchor = item && anchorOf(item);
  const top = anchor ? anchor.box[1] : ROW_TOPS[index];
  return { header: null, top, height: line - top - 0.5 };
});
// Левый край мест — по заголовкам блоков шаблона; правый — по правому краю
// полос и графиков на слайде (992 px), чтобы блок дашборда не подходил
// к тёмной колонке вплотную.
const AREA_LEFT = (() => {
  const item = SLIDE_ITEMS.find((other) => other.home);
  const anchor = item && anchorOf(item);
  return anchor ? anchor.box[0] : 432.4;
})();
const AREA_RIGHT = 992;
const AREA_WIDTH = AREA_RIGHT - AREA_LEFT;
// правая половина — от заголовков правых блоков (вода, ж/д: 545,4 pt)
const RIGHT_HALF = 727.2;
const HALF_GAP = 12;
const HALVES = [
  [AREA_LEFT, RIGHT_HALF - HALF_GAP - AREA_LEFT],
  [RIGHT_HALF, AREA_RIGHT - RIGHT_HALF],
];

// Сохранённый выбор со старыми ключами: блоки дашборда, которые заменил
// блок шаблона, и выведенные блоки прежнего шаблона слайда.
const LEGACY_KEYS = {
  ...Object.fromEntries(SLIDE_ITEMS.filter((item) => item.replaces)
    .map((item) => [item.replaces, item.key])),
  'slide:ports': 'sheet:ports',
};

// Блоки дашборда на слайде — не крупнее блоков шаблона: подписи в блоках
// шаблона — 0,71 дашбордных (9,33 → 6,67 px; значения 16 → 13,33,
// заголовки 13,33 → 12 ужаты меньше). Иначе небольшой блок вставал
// с подписями крупнее, чем у соседей шаблона.
export const SHEET_SCALE = 0.71;

// Рубрики дашборда — белая плашка с серым текстом 13,33 px («Туризм»,
// «Финансы»). На слайде они оформлены как заголовки блоков шаблона:
// жирный чёрный, как «Образование» (titleStyle).
const TITLE_STYLE_ID = 'p1-edu_title';
const isRubric = (element) => {
  const run = ((((element.text || {}).paragraphs || [])[0] || {}).runs || [])[0] || {};
  return element.kind === 'shape' && run.sz === 13.33 && run.color === '#404040';
};
export const RUBRIC_IDS = new Set([
  ...sheetLayout.sheets.flatMap((sheet) => sheet.elements),
  ...Object.values(sheetLayout.sheet1Variants || {}).flatMap((sheet) => sheet.elements),
].filter(isRubric).map((element) => element.id));

// Перекладка блока дашборда под половину ряда. Здравоохранение — две
// колонки по три плитки, как «Образование» в шаблоне: третья колонка
// (младенческая смертность, койки) уходит под первые две, источник —
// на ряд ниже. step — две группы, стоящие одна под другой: по ним шаг ряда.
const STACKS = {
  'sheet:health_half': {
    step: ['metrics_28', 'metrics_31'],
    groups: [
      { group: 'metrics_30', under: 'metrics_28', rows: 2 },
      { group: 'metrics_33', under: 'metrics_29', rows: 2 },
    ],
    below: ['health_source'],
  },
};

// Сдвиги групп и фигур (px листа): { имя группы или фигуры: [dx, dy] }.
const stackMoves = (elements, stack) => {
  const boxOf = (group) => {
    const boxes = elements.filter((element) => (element.groupPath || []).includes(group))
      .map((element) => element.box);
    return boxes.length ? union(boxes) : null;
  };
  const [first, second] = stack.step.map(boxOf);
  if (!first || !second) return null;
  const step = second[1] - first[1];
  const moves = new Map();
  stack.groups.forEach(({ group, under, rows }) => {
    const from = boxOf(group);
    const to = boxOf(under);
    if (from && to) moves.set(group, [to[0] - from[0], to[1] + step * rows - from[1]]);
  });
  (stack.below || []).forEach((name) => moves.set(name, [0, step]));
  return moves;
};

const moved = (element, moves) => {
  const key = (element.groupPath || []).find((group) => moves.has(group))
    || (moves.has(nameOf(element.id)) ? nameOf(element.id) : null);
  if (!key) return element;
  const [dx, dy] = moves.get(key);
  const [x, y, w, h] = element.box;
  return { ...element, box: [x + dx, y + dy, w, h] };
};

const ITEMS = new Map();
SLIDE_ITEMS.forEach((item) => ITEMS.set(item.key, { ...item, source: 'slide' }));
(catalog.sections || []).forEach((section) => (section.items || []).forEach((item) => {
  ITEMS.set(item.key, { ...item, source: 'sheet', section: section.title });
}));

export const chartItem = (key) => ITEMS.get(key);

// Варианты одного графика разной ширины рисуют одни и те же фигуры:
// на слайде он стоит один раз, какой бы вариант ни выбрали.
export const sameKey = (key) => ((chartItem(key) || {}).same) || key;

// Справочник для списка — разделы по темам. Блоки шаблона слайда стоят
// в своих темах рядом с блоками дашборда о том же (place: раздел и
// пункт, перед которым они встают); откуда блок, видно по его подписи.
// Названия — на языке слайда (slideLang.js), ключи те же.
export const chartSections = () => (catalog.sections || []).map((section) => {
  // блок дашборда, который заменил блок шаблона, — на его месте в списке
  const items = section.items.map((item) => ITEMS.get(LEGACY_KEYS[item.key] || item.key));
  SLIDE_ITEMS
    .filter((item) => !item.retired && item.place && item.place.section === section.title)
    .forEach((item) => {
      const at = items.findIndex((other) => other.key === item.place.before);
      items.splice(at < 0 ? items.length : at, 0, ITEMS.get(item.key));
    });
  return {
    title: sectionLabel(section.title),
    items: items.map((item) => ({ ...item, title: chartLabel(item.key, item.title) })),
  };
});

export const directionCharts = (category) => ((catalog.byDirection || {})[category] || [])
  .map((key) => LEGACY_KEYS[key] || key)
  .filter((key, index, list) => list.indexOf(key) === index);

// Есть ли у страны данные под блок: у блоков шаблона — по фигуре-признаку
// (missingBlocks), у блоков дашборда — по его фигурам на листе страны
// (missingCharts).
// Блок шаблона слайда, под который у страны нет данных, уступает место
// своему блоку дашборда, если там у страны есть что показать — обычно
// её альтернатива с дашборда: у Экваториальной Гвинеи нет данных ФАО, и в
// графе «Продовольствие» встаёт её импорт продовольствия
// (food_alt_equatorial_guinea), у стран без ж/д — их текст о железных
// дорогах (решение автора, 2026-10-20). Выбор хранит ключ блока шаблона,
// замена — только при раскладке; ширина у пары одна.
const fallbackOf = (item, missing) => {
  if (!item || item.source !== 'slide' || !missing || !missing.has(item.block)) return null;
  // сначала — блок страны в шаблоне слайда (продовольствие Экв. Гвинеи)
  const own = (item.alts || []).map((key) => ITEMS.get(key))
    .find((alt) => alt && alt.width === item.width && !missing.has(alt.block));
  if (own) return own;
  if (!item.replaces) return null;
  const sheet = ITEMS.get(item.replaces);
  return sheet && sheet.width === item.width && !missing.has(sheet.key) ? sheet : null;
};

// Что на деле встаёт на место ключа у этой страны.
export const placedItem = (key, missing) => {
  const item = chartItem(key);
  return fallbackOf(item, missing) || item;
};

export const itemAvailable = (item, missing) => Boolean(item)
  && (!missing || !missing.has(item.source === 'slide' ? item.block : item.key)
    || Boolean(fallbackOf(item, missing)));

// Состав ряда приводится к правилу «один широкий или два половинных».
// Битое значение (не массив, чужие ключи) даёт пустой ряд, а не падение.
const normalize = (keys) => {
  const list = (Array.isArray(keys) ? keys : []).map((key) => LEGACY_KEYS[key] || key);
  const head = chartItem(list[0]);
  if (head && head.width === 'full') return [head.key];
  const halves = list.slice(0, 2).map((key) => {
    const item = chartItem(key);
    return item && item.width === 'half' ? key : null;
  });
  if (halves[1] && halves[1] === halves[0]) halves[1] = null;
  while (halves.length && !halves[halves.length - 1]) halves.pop();
  return halves;
};

const defaults = (category, used, missing) => {
  const picked = [];
  for (const key of directionCharts(category)) {
    const item = chartItem(key);
    if (item && !used.has(sameKey(key)) && itemAvailable(item, missing)) {
      if (item.width === 'full') {
        if (!picked.length) return [key];
      } else {
        picked.push(key);
        if (picked.length === 2) break;
      }
    }
  }
  return picked;
};

// Блок шаблона по умолчанию встаёт на свою половину (side): у страны
// без моря ж/д остаются справа, как в шаблоне, а не съезжают влево.
const homeSides = (keys) => {
  const items = keys.map(chartItem);
  if (!items.length || items[0].width === 'full') return keys;
  const homeOf = (item) => (item && item.side !== undefined ? item.side : null);
  if (keys.length === 2) {
    return items.some((item, at) => homeOf(item) !== null && homeOf(item) !== at)
      ? [keys[1], keys[0]]
      : keys;
  }
  return homeOf(items[0]) === 1 ? [null, keys[0]] : keys;
};

// Ряды слайда для выбранных направлений: что в каждом стоит.
// reserved — графики, уже стоящие на месте карты (resolveLeft): в ряды
// они не встают ни правкой, ни по умолчанию.
export const resolveRows = (directions, overrides, missing, reserved = []) => {
  const titles = (directions || []).slice(0, ROWS.length);
  // Сначала правки, по порядку рядов: график, уже занятый рядом выше,
  // из правки нижнего ряда выпадает, как и график, под который у страны
  // нет данных (правка из файла выбора или от другой страны). Если из
  // правки не осталось ничего, ряд берёт графики по умолчанию.
  const used = new Set((reserved || []).filter(Boolean).map(sameKey));
  const customs = titles.map((title) => {
    if (!overrides || !Object.prototype.hasOwnProperty.call(overrides, title)) return null;
    const raw = normalize(overrides[title]);
    const wanted = normalize(raw.map((key) => (
      key && itemAvailable(chartItem(key), missing) ? key : null)));
    const free = normalize(wanted.map((key) => (key && used.has(sameKey(key)) ? null : key)));
    if (raw.some(Boolean) && !free.some(Boolean)) return null;
    free.forEach((key) => key && used.add(sameKey(key)));
    return free;
  });
  return titles.map((title, index) => {
    const category = directionOf(title);
    const custom = customs[index];
    let keys = custom;
    if (!keys) {
      keys = homeSides(defaults(category, used, missing));
      keys.forEach((key) => key && used.add(sameKey(key)));
    }
    return {
      index, title, category, keys, custom: Boolean(custom),
    };
  });
};

// Графики вместо карты (решение автора, 2026-10-20): в левой колонке
// вместо карты с легендой и источником — места по уровням рядов, в каждое
// встаёт половинный график, как в половину ряда. Левый край и ширина —
// по рамке карты шаблона, верх и высота — как у ряда. Номер «ряда» места
// слева — вне 0–2: блоки шаблона с родным рядом (home) не должны
// принять место слева за свой ряд.
export const MAP_FRAME = (slideSheet().elements.find((element) => element.id === 'p1-map') || {}).box
  || [35, 98.1, 361.1, 510.6];
const LEFT_ROW_BASE = 100;
export const leftPlaces = (keys) => ROWS.map((row, index) => ({
  part: 0,
  key: (keys && keys[index]) || null,
  box: [MAP_FRAME[0], row.top, MAP_FRAME[2], row.height],
  left: index,
}));
// «ряд» для места слева: один половинный график, без направления
export const leftRow = (index, key) => ({
  index: LEFT_ROW_BASE + index, left: index, title: null, category: null, keys: [key || null], custom: false,
});

// Места слева, как их рисовать: только половинные графики, под которые у
// страны есть данные, без повторов (первое место главнее); старые ключи —
// новыми. null — на месте карта.
export const resolveLeft = (slots, missing) => {
  if (!Array.isArray(slots)) return null;
  const used = new Set();
  return ROWS.map((_, index) => {
    const raw = slots[index];
    const key = raw ? (LEGACY_KEYS[raw] || raw) : null;
    const item = key ? chartItem(key) : null;
    if (!item || item.width !== 'half' || !itemAvailable(item, missing) || used.has(sameKey(key))) {
      return null;
    }
    used.add(sameKey(key));
    return key;
  });
};

// Места ряда: занятые графиками и свободные под «+ добавить».
export const rowPlaces = (row) => {
  const { top, height } = ROWS[row.index];
  const full = [AREA_LEFT, top, AREA_WIDTH, height];
  const half = (part) => [HALVES[part][0], top, HALVES[part][1], height];
  const head = chartItem(row.keys[0]);
  if (head && head.width === 'full') {
    return [{ part: 0, key: head.key, box: full, full: true }];
  }
  if (!row.keys.some(Boolean)) return [{ part: 0, key: null, box: full, full: true }];
  return [0, 1].map((part) => ({ part, key: row.keys[part] || null, box: half(part) }));
};

// Новый состав ряда после выбора графика на место part. Широкий занимает
// ряд целиком; половинный, уже стоящий в соседней половине, меняется
// с ней местами — повтора «Порты · Порты» не бывает.
export const withChoice = (row, part, key) => {
  const item = chartItem(key);
  if (!item) return row.keys;
  if (item.width === 'full') return [key];
  const head = chartItem(row.keys[0]);
  if (head && head.width === 'full') return normalize(part === 1 ? [null, key] : [key]);
  const next = [row.keys[0] || null, row.keys[1] || null];
  const at = next.indexOf(key);
  if (at >= 0 && at !== part) next[at] = next[part];
  next[part] = key;
  return normalize(next);
};

// Убрать график: половина остаётся пустой на своём месте, соседняя не
// съезжает.
export const withoutPart = (row, part) => normalize(row.keys.map((key, index) => (
  index === part ? null : key
)));

const sameKeys = (a, b) => normalize(a).join('|') === normalize(b).join('|');

// Вернуть первоначальный график на место part. initial — состав ряда
// по умолчанию, каким он был бы без правки при остальных рядах как есть.
// Место во весь ряд или широкий график по умолчанию возвращают ряд
// целиком. Ответ — {keys, next}: графики, которые встанут на место, и
// новый состав ряда (null — правка снимается, ряд снова по умолчанию);
// null — на месте и так первоначальный график.
export const restorePart = (row, part, initial) => {
  const head = chartItem(initial[0]);
  const place = rowPlaces(row).find((item) => item.part === part);
  if ((head && head.width === 'full') || !place || place.full) {
    return sameKeys(row.keys, initial) ? null : { keys: initial.filter(Boolean), next: null };
  }
  const key = initial[part] || null;
  if (!key || key === row.keys[part]) return null;
  const next = withChoice(row, part, key);
  return { keys: [key], next: sameKeys(next, initial) ? null : next };
};

// ---------------------------------------------------------------- отрисовка

// Фигура, которую блок не берёт, хотя она в его группе: у энергетики
// без текста — текст о секторе, рубрика и серая подложка (exclude), у
// турпотока — вложенные плитки вклада в ВВП и занятость (excludeGroups).
const excluded = (item, element) => (item.exclude || []).includes(nameOf(element.id))
  || (element.groupPath || []).some((group) => (item.excludeGroups || []).includes(group));

// Часть блока — вложенные группы внутри его группы (плитки «Туризма»).
const inParts = (item, element) => (element.groupPath || [])
  .some((group) => (item.parts || []).includes(group));

// Рамка блока дашборда на листе страны: по фигурам его групп, стоящим
// на листе (запаркованные за краем альтернативы не в счёт).
const sheetRegion = (item, country) => {
  const sheet = sheetOf(sheetLayout, item.page, country);
  if (!sheet) return null;
  const boxes = sheet.elements
    .filter((element) => !excluded(item, element))
    .filter((element) => item.groups.includes((element.groupPath || [])[0])
      || inParts(item, element)
      || (item.names || []).includes(nameOf(element.id)))
    .map((element) => element.box)
    .filter(([x, y, w]) => x + w > 0 && x < sheetLayout.w && y >= 0 && y < sheetLayout.h);
  return boxes.length ? union(boxes) : null;
};

// Фигуры дашборда в рамке блока — по центру фигуры. Так в блок попадают
// и альтернативы страны, переставленные на его место (туризм Либерии),
// и не попадают снятые с листа.
const inRegion = (element, [x, y, w, h]) => {
  const [ex, ey, ew, eh] = element.box;
  const cx = ex + ew / 2;
  const cy = ey + eh / 2;
  return cx >= x - 2 && cx <= x + w + 2 && cy >= y - 2 && cy <= y + h + 2;
};

// фигура целиком в рамке блока
const within = (element, [x, y, w, h]) => {
  const [ex, ey, ew, eh] = element.box;
  return ex >= x - 2 && ey >= y - 2 && ex + ew <= x + w + 2 && ey + eh <= y + h + 2;
};

// группы, которые принадлежат другим блокам справочника
const CATALOG_GROUPS = new Set([...ITEMS.values()]
  .filter((item) => item.source === 'sheet')
  .flatMap((item) => item.groups || []));

// Свои фигуры блока: его группы, альтернативы страны и подписи без группы
// в его рамке. Чужие блоки справочника («Экспорт, 2024 г.» рядом с
// импортом), разделительные линии листа и пустые заглушки дашборда —
// мимо. Фигура без группы и без текста — только целиком в рамке: фоновая
// плашка на всю ширину листа (у Гамбии под инвесторами) центром тоже
// попадает в блок и ужимала бы его до миниатюры. Фигуры, названные в
// справочнике (names), — всегда.
const ownElements = (item, all, region) => all.filter((element) => {
  if (excluded(item, element)) return false;
  if ((item.names || []).includes(nameOf(element.id))) return true;
  if (!inRegion(element, region) || element.blank) return false;
  if (inParts(item, element)) return true;
  const group = (element.groupPath || [])[0];
  if (!group) return element.kind !== 'line' && (Boolean(element.text) || within(element, region));
  return item.groups.includes(group) || !CATALOG_GROUPS.has(group);
});

// Рамка фигуры вместе с текстом, который выступает за неё (источник в
// две строки при рамке на одну, у GNQ под образованием): иначе место ряда
// обрезало бы его или он заходил бы на рубрику следующего ряда.
const drawnBox = (element) => {
  const { text, box } = element;
  if (!text || !text.wrap || !(text.paragraphs || []).length) return box;
  const [x, y, w, h] = box;
  const [left = 0, top = 0, right = 0, bottom = 0] = text.pad || [];
  const need = textHeight(text.paragraphs, w - left - right) + top + bottom;
  if (need <= h + 0.5) return box;
  if (text.anchor === 'flex-end') return [x, y + h - need, w, need];
  if (text.anchor === 'center') return [x, y - (need - h) / 2, w, need];
  return [x, y, w, need];
};

const sheetCacheFor = (cache, page, country) => {
  // блоки дашборда — на языке слайда: у английского макета тот же лист
  // с английским текстом шаблона
  if (!cache.has(page)) {
    cache.set(page, sheetElements(page, country, country, slideLanguage().sheetLayout) || []);
  }
  return cache.get(page);
};

// Блоки дашборда, под которые у страны ничего нет: рамки на листе нет или
// все графики блока — пустые заглушки (у Эритреи «Сельское хозяйство»).
export const missingCharts = (country) => {
  const missing = new Set();
  if (!country) return missing;
  const cache = new Map();
  ITEMS.forEach((item) => {
    if (item.source !== 'sheet') return;
    const region = sheetRegion(item, country);
    if (!region) {
      missing.add(item.key);
      return;
    }
    const inside = sheetCacheFor(cache, item.page, country)
      .filter((element) => inRegion(element, region));
    const charts = inside.filter((element) => element.kind === 'chart');
    const filled = inside.some((element) => !element.blank && (element.kind !== 'chart'
      || (element.chart && (element.chart.series || element.chart.nodes))));
    if (!filled || (charts.length && charts.every((element) => element.blank))) missing.add(item.key);
  });
  return missing;
};

// Раскладка места ряда — общая для веба и выгрузки: чьи фигуры (id), их
// рамка в исходных координатах, масштаб и левый верхний угол на слайде.
// У блока шаблона слайда фигуры — его собственные на слайде (home — стоит
// на родном месте, ничего не двигается); у блока дашборда — фигуры листа
// страны (page).
export const placeLayout = ({
  place, row, country, sheetCache, missing,
}) => {
  const item = placedItem(place.key, missing);
  if (!item) return null;
  if (item.source === 'slide') {
    const members = new Set(SLIDE_MEMBERS.get(item.key));
    const template = slideSheet().elements.filter((element) => members.has(element.id));
    if (!template.length) return null;
    // заимствованная рубрика (продовольствие Экв. Гвинеи): фигура блока
    // ФАО на своём месте над заголовком альтернативы (borrowedRubric)
    const borrowed = item.group ? borrowedRubric(item.group) : null;
    const rubricElement = borrowed
      && slideSheet().elements.find((element) => element.id === borrowed.id);
    if (rubricElement) template.push({ ...rubricElement, box: borrowed.box });
    // запасные фигуры блока на слайде, запаркованные за краем (metrics_el_alt),
    // рамку блока не раздувают: на месте они встают внутрь неё
    const { w: slideW, h: slideH } = slideLayout;
    const parked = (box) => item.home && (box[0] >= slideW || box[1] >= slideH);
    // запасная группа (alt) в рамку блока не входит, где бы ни лежала:
    // у «Цифровой экономики» она над блоком, а не за краем слайда
    const spare = (element) => Boolean(item.alt) && (element.groupPath || []).includes(item.alt);
    const framed = template.filter((element) => !parked(element.box) && !spare(element));
    const bbox = union((framed.length ? framed : template).map((element) => element.box));
    const ids = new Set(template.map((element) => element.id));
    // в родном ряду и на родной половине блок стоит ровно на своём месте
    const home = Boolean(item.home) && item.home.row === row.index
      && (place.full || item.home.part === place.part);
    if (home) {
      return {
        source: 'slide', item, ids, bbox, scale: 1, home, x: bbox[0], y: bbox[1],
      };
    }
    // В чужом месте блок встаёт заголовком в левый верхний угол места,
    // как заголовки блоков в шаблоне; рамка графика левее заголовка (поле
    // подписей оси у агро) остаётся левее. Вода — заголовком на уровне
    // подзаголовка еды, под общей рубрикой. Ужимается, только если не
    // влезает от заголовка до правого края и низа места.
    const anchor = (rubricElement ? { box: borrowed.box } : anchorOf(item) || {}).box || bbox;
    let offset = 0;
    // без еды в ряду общей рубрики над водой нет — вода встаёт в верх места
    if (item.alignWith && (row.keys || []).includes(item.alignWith.key)) {
      const other = chartItem(item.alignWith.key);
      const rubric = other && anchorOf(other);
      const level = other && anchorOf(other, item.alignWith.name);
      if (rubric && level) offset = level.box[1] - rubric.box[1];
    }
    const scale = Math.min(
      1,
      place.box[2] / (bbox[0] + bbox[2] - anchor[0]),
      (place.box[3] - offset) / (bbox[1] + bbox[3] - anchor[1]),
    );
    return {
      source: 'slide', item, ids, bbox, scale, home,
      x: place.box[0] - (anchor[0] - bbox[0]) * scale,
      y: place.box[1] + offset - (anchor[1] - bbox[1]) * scale,
    };
  }
  const region = sheetRegion(item, country);
  if (!region) return null;
  let elements = ownElements(item, sheetCacheFor(sheetCache, item.page, country), region);
  if (!elements.length) return null;
  const stack = STACKS[item.key];
  const moves = stack ? stackMoves(elements, stack) : null;
  if (moves) elements = elements.map((element) => moved(element, moves));
  // рамка — по тому, что рисуется: альтернативы стран бывают шире шаблона
  // (текст вместо ж/д у Сомали), и обрезка по шаблонной рамке резала слова.
  // У переложенного блока рамка — по новым местам фигур.
  const bbox = union([...(moves ? [] : [region]), ...elements.map(drawnBox)]);
  const scale = Math.min(SHEET_SCALE, place.box[2] / bbox[2], place.box[3] / bbox[3]);
  return {
    source: 'sheet', item, page: item.page, ids: new Set(elements.map((element) => element.id)),
    elements, bbox, scale, home: false, x: place.box[0], y: place.box[1], moves,
  };
};

// Оформление заголовка блока шаблона («Образование»): кегль, жирность, цвет.
export const titleStyle = () => {
  const element = slideSheet().elements.find((item) => item.id === TITLE_STYLE_ID);
  const run = ((((element && element.text) || {}).paragraphs || [])[0] || {}).runs || [];
  const first = run[0] || {};
  return { sz: first.sz || 8.27, b: first.b !== undefined ? first.b : true, color: first.color || '#000000' };
};

// Рубрика дашборда как заголовок блока шаблона. Кегль — до масштаба блока:
// на слайде он ужимается вместе с блоком и выходит ровно кеглем шаблона.
const asTitle = (element, scale) => {
  if (!RUBRIC_IDS.has(element.id) || !element.text) return element;
  const style = titleStyle();
  return {
    ...element,
    // в одну строку: рамка плашки рассчитана на нежирный текст
    text: {
      ...element.text,
      wrap: false,
      paragraphs: element.text.paragraphs.map((paragraph) => ({
        ...paragraph,
        runs: (paragraph.runs || []).map((run) => ({
          ...run, sz: style.sz / scale, b: style.b, color: style.color,
        })),
      })),
    },
  };
};

// Что рисуется на месте ряда в вебе: раскладка плюс готовые фигуры.
export const placeView = ({
  place, row, slideElements, country, sheetCache, missing,
}) => {
  const layout = placeLayout({
    place, row, country, sheetCache, missing,
  });
  if (!layout) return null;
  const elements = layout.source === 'slide'
    ? slideElements.filter((element) => layout.ids.has(element.id))
    : layout.elements.map((element) => asTitle(element, layout.scale));
  return {
    elements, bbox: layout.bbox, scale: layout.scale, x: layout.x, y: layout.y,
    clip: layout.source === 'sheet',
  };
};

// Рубрика ряда — название направления (на языке слайда); рамка шаблона
// растягивается под текст (в шаблоне она по размеру своей подписи).
export const rowHeader = (row) => {
  // в нынешнем шаблоне рубрик у рядов нет — ряды разделены линиями
  if (!ROWS[row.index].header) return null;
  const element = slideSheet().elements.find((item) => item.id === ROWS[row.index].header);
  if (!element || !element.text) return null;
  const paragraph = element.text.paragraphs[0] || {};
  const run = (paragraph.runs || [])[0] || {};
  const [left, , right] = element.text.pad || [];
  const title = directionLabel(row.category);
  const need = measure(title, `${run.sz || 13.33}px ${run.font || 'Arial'}`)
    + (left || 0) + (right || 0);
  // своё название в своей рамке — ровно как в шаблоне; иначе по тексту,
  // одинаково в любом ряду
  const own = (paragraph.runs || []).map((item) => item.t).join('').trim() === title;
  const width = own && need <= element.box[2]
    ? element.box[2]
    : Math.min(need + 6, AREA_WIDTH);
  return {
    ...element,
    box: [element.box[0], element.box[1], width, element.box[3]],
    text: {
      ...element.text,
      paragraphs: [{ ...paragraph, runs: [{ ...run, t: title }] }],
    },
  };
};
