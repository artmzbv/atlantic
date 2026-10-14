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
import catalog from '../data/slide/charts.json';
import { sheetOf } from './content';
import { sheetElements } from '../components/Sheet/Sheet';
import { ROW_HEADERS, directionOf, slideSheet } from './slideContent';
import { measure, textHeight } from './slideFit';

// Ряды шаблона слайда: рубрика и место под графики (px слайда).
export const ROWS = [
  // ж/д шаблона опускается до 318, но место ряда кончается у рубрики
  // следующего (306): иначе пустое место и вписанные блоки на неё заходят
  { header: ROW_HEADERS[0], top: 120, height: 186 },
  { header: ROW_HEADERS[1], top: 331, height: 182 },
  { header: ROW_HEADERS[2], top: 550, height: 153 },
];
const AREA_LEFT = 395;
const AREA_WIDTH = 478;
// половины ряда — по портам и ж/д шаблона
const HALVES = [[395, 227], [624, 249]];

// Блоки шаблона слайда. block — блок в смысле наличия данных у страны
// (missingBlocks): у стран без моря портов нет.
export const SLIDE_ITEMS = [
  {
    key: 'slide:ports',
    title: 'Порты',
    width: 'half',
    home: { row: 0, part: 0 },
    group: 'ports',
    block: 'ports',
    place: { section: 'Инфраструктура', before: 'sheet:ports' },
  },
  {
    key: 'slide:rails',
    title: 'Железные дороги',
    width: 'half',
    home: { row: 0, part: 1 },
    names: ['TextBox 25', 'TextBox 27', 'TextBox 45', 'rail_status_chart'],
    block: 'rails',
    place: { section: 'Инфраструктура', before: 'sheet:rails' },
  },
  // Плитки энергетики шаблона слайда выведены из оборота: энергетика на
  // слайде — блок дашборда без текста (sheet:energy_tiles в charts.json),
  // она рисуется так же, как на листе (запасная плитка, среднее по
  // Африке, источники). Фигуры шаблона остаются в справочнике, чтобы
  // сниматься со слайда, а сохранённый выбор «slide:energy» ведёт на
  // новый блок (LEGACY_KEYS).
  {
    key: 'slide:energy',
    title: 'Энергетика: плитки и генерация',
    retired: true,
    width: 'full',
    home: { row: 1, part: 0 },
    names: ['el_access', 'el_rank', 'TextBox 191', 'TextBox 193', 'text_box', 'TextBox 76',
      'generation_title', 'generation_chart'],
    groups: ['metrics_11', 'metrics_12'],
    block: 'generation',
  },
  {
    key: 'slide:agro',
    title: 'Продовольственная безопасность',
    width: 'full',
    home: { row: 2, part: 0 },
    names: ['agro_chart'],
    block: 'agro',
    place: { section: 'Ресурсы и инвестиции', before: 'sheet:energy_tiles' },
  },
  // тот же баланс культур половиной ряда. Фигура шаблона у них одна,
  // поэтому на слайде стоит только один из двух вариантов (same)
  {
    key: 'slide:agro_half',
    title: 'Продовольственная безопасность',
    width: 'half',
    names: ['agro_chart'],
    block: 'agro',
    same: 'slide:agro',
    place: { section: 'Ресурсы и инвестиции', before: 'sheet:energy_tiles' },
  },
];

// Ключи выведенных блоков → блоки, которые встали на их место.
const LEGACY_KEYS = { 'slide:energy': 'sheet:energy_tiles' };

const nameOf = (id) => id.slice(id.indexOf('-') + 1);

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
export const chartSections = () => (catalog.sections || []).map((section) => {
  const items = section.items.map((item) => ITEMS.get(item.key));
  SLIDE_ITEMS
    .filter((item) => !item.retired && item.place && item.place.section === section.title)
    .forEach((item) => {
      const at = items.findIndex((other) => other.key === item.place.before);
      items.splice(at < 0 ? items.length : at, 0, ITEMS.get(item.key));
    });
  return { title: section.title, items };
});

export const directionCharts = (category) => (catalog.byDirection || {})[category] || [];

// Есть ли у страны данные под блок: у блоков шаблона — по фигуре-признаку
// (missingBlocks), у блоков дашборда — по его фигурам на листе страны
// (missingCharts).
export const itemAvailable = (item, missing) => Boolean(item)
  && (!missing || !missing.has(item.source === 'slide' ? item.block : item.key));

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

// Блок шаблона по умолчанию встаёт на свою родную половину: у страны
// без моря ж/д остаются справа, как в шаблоне, а не съезжают влево.
const homeSides = (keys, index) => {
  const items = keys.map(chartItem);
  if (!items.length || items[0].width === 'full') return keys;
  const homeOf = (item) => (item && item.home && item.home.row === index ? item.home.part : null);
  if (keys.length === 2) {
    return items.some((item, at) => homeOf(item) !== null && homeOf(item) !== at)
      ? [keys[1], keys[0]]
      : keys;
  }
  return homeOf(items[0]) === 1 ? [null, keys[0]] : keys;
};

// Ряды слайда для выбранных направлений: что в каждом стоит.
export const resolveRows = (directions, overrides, missing) => {
  const titles = (directions || []).slice(0, ROWS.length);
  // Сначала правки, по порядку рядов: график, уже занятый рядом выше,
  // из правки нижнего ряда выпадает, как и график, под который у страны
  // нет данных (правка из файла выбора или от другой страны). Если из
  // правки не осталось ничего, ряд берёт графики по умолчанию.
  const used = new Set();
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
      keys = homeSides(defaults(category, used, missing), index);
      keys.forEach((key) => key && used.add(sameKey(key)));
    }
    return {
      index, title, category, keys, custom: Boolean(custom),
    };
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

// ---------------------------------------------------------------- отрисовка

const union = (boxes) => {
  const x = Math.min(...boxes.map((box) => box[0]));
  const y = Math.min(...boxes.map((box) => box[1]));
  const right = Math.max(...boxes.map((box) => box[0] + box[2]));
  const bottom = Math.max(...boxes.map((box) => box[1] + box[3]));
  return [x, y, right - x, bottom - y];
};

// фигуры блока шаблона слайда
export const slideMembers = (item) => slideSheet().elements
  .filter((element) => (item.group && (element.groupPath || []).includes(item.group))
    || (item.groups || []).some((group) => (element.groupPath || []).includes(group))
    || (item.names || []).includes(nameOf(element.id)))
  .map((element) => element.id);

const SLIDE_MEMBERS = new Map(SLIDE_ITEMS.map((item) => [item.key, slideMembers(item)]));
export const allSlideMembers = () => new Set([...SLIDE_MEMBERS.values()].flat());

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
  if (!cache.has(page)) cache.set(page, sheetElements(page, country, country) || []);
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
  const item = chartItem(place.key);
  if (!item) return null;
  if (item.source === 'slide') {
    const members = new Set(SLIDE_MEMBERS.get(item.key));
    const template = slideSheet().elements.filter((element) => members.has(element.id));
    if (!template.length) return null;
    const bbox = union(template.map((element) => element.box));
    const ids = new Set(template.map((element) => element.id));
    // в родном ряду и на родной половине блок стоит ровно на своём месте
    const home = Boolean(item.home) && item.home.row === row.index
      && (place.full || item.home.part === place.part);
    const scale = home ? 1 : Math.min(1, place.box[2] / bbox[2], place.box[3] / bbox[3]);
    return {
      source: 'slide', item, ids, bbox, scale, home,
      x: home ? bbox[0] : place.box[0],
      y: home ? bbox[1] : place.box[1],
    };
  }
  const region = sheetRegion(item, country);
  if (!region) return null;
  const elements = ownElements(item, sheetCacheFor(sheetCache, item.page, country), region);
  if (!elements.length) return null;
  // рамка — по тому, что рисуется: альтернативы стран бывают шире шаблона
  // (текст вместо ж/д у Сомали), и обрезка по шаблонной рамке резала слова
  const bbox = union([region, ...elements.map(drawnBox)]);
  const scale = Math.min(1, place.box[2] / bbox[2], place.box[3] / bbox[3]);
  return {
    source: 'sheet', item, page: item.page, ids: new Set(elements.map((element) => element.id)),
    elements, bbox, scale, home: false, x: place.box[0], y: place.box[1],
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
    : layout.elements;
  return {
    elements, bbox: layout.bbox, scale: layout.scale, x: layout.x, y: layout.y,
    clip: layout.source === 'sheet',
  };
};

// Рубрика ряда — название направления; рамка шаблона растягивается
// под текст (в шаблоне она по размеру своей подписи).
export const rowHeader = (row) => {
  const element = slideSheet().elements.find((item) => item.id === ROWS[row.index].header);
  if (!element || !element.text) return null;
  const paragraph = element.text.paragraphs[0] || {};
  const run = (paragraph.runs || [])[0] || {};
  const [left, , right] = element.text.pad || [];
  const need = measure(row.category, `${run.sz || 13.33}px ${run.font || 'Arial'}`)
    + (left || 0) + (right || 0);
  // своё название в своей рамке — ровно как в шаблоне; иначе по тексту,
  // одинаково в любом ряду
  const own = (paragraph.runs || []).map((item) => item.t).join('').trim() === row.category;
  const width = own && need <= element.box[2]
    ? element.box[2]
    : Math.min(need + 6, AREA_WIDTH);
  return {
    ...element,
    box: [element.box[0], element.box[1], width, element.box[3]],
    text: {
      ...element.text,
      paragraphs: [{ ...paragraph, runs: [{ ...run, t: row.category }] }],
    },
  };
};
