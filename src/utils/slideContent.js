// Контент страны для формата слайда.
//
// Слайд — отдельный макет (src/data/slide/layout.json), но данные у него
// те же, что у дашборда: фигуры на слайде названы так же, как в шаблоне
// листов. Поэтому контент не дублируется, а переадресуется по ИМЕНИ
// фигуры: ports_title на слайде получает то же, что p2-ports_title листа.
// Рамки (boxes) не переносятся — геометрия слайда своя.

import sheetLayout from '../data/sheet/layout.json';
import reference from '../data/slide/directions.json';
import { applyContent } from './content';
import {
  fitScale, legendPlan, paragraphsHeight, scaleParagraphs,
} from './slideFit';
import {
  directionLabel, itemLabel, slideLanguage, slideText,
} from './slideLang';

const nameOf = (id) => id.slice(id.indexOf('-') + 1);

// имя фигуры → id в макете дашборда; имена на нескольких листах
// отбрасываются, чтобы контент не поехал не в тот блок
const dashboardIds = () => {
  const found = new Map();
  const clashed = new Set();
  sheetLayout.sheets.forEach((sheet) => {
    (sheet.elements || []).forEach((element) => {
      const name = nameOf(element.id);
      if (found.has(name)) clashed.add(name);
      else found.set(name, element.id);
    });
  });
  clashed.forEach((name) => found.delete(name));
  return found;
};

// Фигуры, которые автор назвал по-своему. Остальное сходится по имени
// само: блоки шаблона слайда скопированы из дашборда вместе с именами
// (roads_chart, el_access, ind_internet…). Безымянные «TextBox N» контент
// по имени не берут: при копировании блоков их номера совпадали с чужими
// фигурами дашборда (подпись легенды карты ← подпись treemap ВВП).
const MANUAL = {
  // карта на слайде одна, а в дашборде их три: берём инфраструктурную
  map: 'p2-infra_map',
  // год доступа к электричеству — тот же, что под плиткой дашборда
  'TextBox 3588': 'p1-TextBox 3588',
  // название страны на слайде — из заголовка дашборда (countryRuns)
  country: 'p1-title',
};

const GENERIC = /^(TextBox|Rectangle|Прямоугольник|Скругленный прямоугольник|Группа|Group|Диаграмма|Chart|Таблица|Рисунок|Picture|Овал|Freeform|Полилиния|Прямая соединительная линия|Заголовок)\s*\d/;

// Подписи на карте, нарисованные под страну-образец: у остальных стран они
// указывали бы в пустое место, поэтому снимаются. В шаблоне Гвинеи таких нет.
const SKIP = new Set([]);

const IDS = dashboardIds();

// Графики слайда с автоматической осью, хотя и в шаблоне слайда, и в
// дашборде граница прибита: калорийность — под Гвинею (3 500), у Чада
// (2 567) ось нужна до 3 000.
const AUTO_AXIS = new Set(['food_chart']);

// Диаграммы дашборда по id — по ним видно, автоматическая ли у графика ось.
const DASHBOARD_CHARTS = new Map(sheetLayout.sheets
  .flatMap((sheet) => sheet.elements || [])
  .filter((element) => element.chart)
  .map((element) => [element.id, element.chart]));

const sourceFor = (id) => {
  const name = nameOf(id);
  if (name in MANUAL) return MANUAL[name];
  return GENERIC.test(name) ? null : IDS.get(name);
};

// Лист слайда на текущем языке (slideLang.js): у английского другой текст
// шаблона, геометрия та же.
export const slideSheet = () => slideLanguage().slideLayout.sheets[0];

export const slideSize = () => ({ w: slideLanguage().slideLayout.w, h: slideLanguage().slideLayout.h });

// Блоки шаблона слайда, под которые у страны может не быть данных: у стран
// без моря нет портов, у 17 стран нет ж/д, у Эритреи и Экваториальной
// Гвинеи нет данных ФАО. key — фигура, по данным которой это видно. Такой
// блок не ставится в ряд, а не стоит пустой рамкой под рубрикой. Состав
// блоков (какие фигуры переносятся) — SLIDE_ITEMS в slideRows.js.
const BLOCKS = [
  { id: 'roads', key: 'roads_chart' },
  { id: 'rails', key: 'rail_km' },
  { id: 'food', key: 'food_chart' },
  { id: 'water', key: 'water_chart' },
  { id: 'edu', key: 'gov_exp_on_edu_%_gdp' },
  { id: 'pop', key: 'pop_chart' },
  { id: 'digit', key: 'ind_internet' },
  { id: 'energy', key: 'el_access' },
  { id: 'agro', key: 'agro_chart' },
  { id: 'top_com', key: 'top_com_chart' },
]


const plainText = (value) => (Array.isArray(value) ? value : [value]).flat(Infinity)
  .map((run) => (run && typeof run === 'object' ? (run.t ?? '') : (run ?? '')))
  .join('')
  .trim();

const slideElement = (name) => slideSheet().elements.find((element) => nameOf(element.id) === name);

// «Продовольственная безопасность» на слайде — 5 культур × 3 ряда
// использования (Потребление и др., Переработка, Экспорт), как в шаблоне.
// У дашборда тот же баланс нарисован парами «Ресурсы / Использование»:
// культура p занимает категории 2p (ресурсы) и 2p+1 (использование),
// p = 0 — «Остальные», дальше культуры от меньшей к top_1 наверху.
// Названия культур — в p1-top_N_production_name. «Изменение запасов» на
// стороне использования в шаблоне ряда не имеет и отбрасывается: каждый
// отрезок слайда тогда совпадает с подписью того же отрезка дашборда.
const AGRO_CROPS = [1, 2, 3, 4].map((n) => `p1-top_${n}_production_name`);
const AGRO_TICKS = 7;   // делений на оси не больше, как в импорте
const GLYPH = 0.53;     // средняя ширина знака Arial, в кеглях

const formatValue = (value, decimals) => value.toLocaleString('ru-RU', {
  minimumFractionDigits: decimals, maximumFractionDigits: decimals,
});

const agroSlideChart = (country, element) => {
  const dash = ((country && country.charts) || {})['p1-agro_chart'];
  const template = element && element.chart;
  if (!dash || !dash.series || !template || !template.plot) return null;
  const crops = AGRO_CROPS.map((id) => plainText((country.text || {})[id])).filter(Boolean);
  if (!crops.length) return null;

  // длинное название культуры PowerPoint обрезает по слову
  // («Крахмалистые…»), а не посреди слова
  const catSize = ((template.axis || {}).catFont || {}).sz || 9.33;
  const fits = Math.floor((Math.round(template.plot.x * element.box[2]) - 12) / (GLYPH * catSize));
  const short = (name) => {
    if (name.length <= fits) return name;
    let kept = '';
    name.split(' ').some((word) => {
      const next = kept ? `${kept} ${word}` : word;
      if (next.length > fits - 1) return true;
      kept = next;
      return false;
    });
    return `${kept || name.slice(0, fits - 1)}…`;
  };
  const categories = [template.categories[0], ...crops.slice().reverse().map(short)];

  const byName = new Map(dash.series.map((series) => [String(series.name || '').trim(), series]));
  const rows = template.series.map((series, index) => {
    const source = byName.get(String(series.name).trim()) || dash.series[index];
    return categories.map((_, pair) => {
      const value = source && source.values ? source.values[2 * pair + 1] : null;
      return value === undefined ? null : value;
    });
  });
  const top = Math.max(...categories.map((_, index) => rows
    .reduce((sum, row) => sum + (row[index] || 0), 0)));
  if (!(top > 0)) return null;

  // ось — шаг 1/2/5×10ⁿ, не больше 7 делений, максимум без запаса:
  // у Танзании это 0…20 с шагом 5, как в шаблоне
  const rough = top / AGRO_TICKS;
  const power = 10 ** Math.floor(Math.log10(rough));
  const valUnit = [1, 2, 5, 10].map((factor) => factor * power)
    .find((step) => step >= rough - 1e-12);
  const valMax = Math.ceil(top / valUnit - 1e-9) * valUnit;

  // Подпись снимается, если не помещается в свой отрезок: в образце сняты
  // 0,52 и 0,37 на отрезках 9 и 7 px и оставлены «1» на 21–23 px.
  const plotWidth = template.plot.w * element.box[2];
  const labelFont = (template.series.find((series) => series.labels && series.labels.font) || {}).labels;
  const labelSize = (labelFont && labelFont.font && labelFont.font.sz) || 9.33;
  const fitsIn = (value, decimals) => value > 0 && value * (plotWidth / valMax)
    >= GLYPH * labelSize * formatValue(value, decimals).length + 8;
  const kept = rows.flat().filter((value) => value !== null && fitsIn(value, 0));
  const decimals = kept.some((value) => Math.abs(value) < 0.95) ? 1 : 0;

  return {
    categories,
    valMax,
    valUnit,
    labelNumFmt: decimals ? '#,##0.0' : '#,##0',
    series: template.series.map((series, index) => ({
      name: series.name,
      values: rows[index],
      labels: {
        points: Object.fromEntries(rows[index]
          .map((value, at) => [value, at])
          .filter(([value]) => value !== null && !fitsIn(value, decimals))
          .map(([, at]) => [String(at), { delete: true }])),
      },
    })),
  };
};

// Есть ли у страны данные под фигуру слайда.
const hasData = (country, name, agro) => {
  if (name === 'agro_chart') return Boolean(agro);
  const source = sourceFor(`p1-${name}`);
  if (!source) return true;
  if ((country.hidden || []).includes(source)) return false;
  if (((country.charts || {})[source]) === null) return false;
  // график, которого импорт не дал (у Эритреи и Экваториальной Гвинеи нет
  // данных ФАО), — тоже нет данных: иначе на слайде вставал образец шаблона
  if (DASHBOARD_CHARTS.has(source) && (country.charts || {})[source] === undefined) return false;
  const text = (country.text || {})[source];
  if (text === undefined) return true;
  const plain = plainText(text);
  // «—» — значения нет; «0 г.» — года нет (так у 16 стран в плитке потерь)
  return Boolean(plain) && !/^[—–-]$/.test(plain) && !/^0\s*г\.?$/.test(plain);
};

// Блоки, под которые у страны нет данных: на слайде их нет при любом выборе.
export const missingBlocks = (country, agro) => {
  const missing = new Set();
  if (!country) return missing;
  const crops = agro === undefined ? agroSlideChart(country, slideElement('agro_chart')) : agro;
  BLOCKS.forEach((block) => {
    if (!hasData(country, block.key, crops)) missing.add(block.id);
  });
  return missing;
};

// Подгонка текста по тому, что реально нарисуется: прогоны страны,
// сведённые с оформлением шаблона слайда (кегль, жирность, шрифт), а не
// сырые строки, которые мерились бы кеглем 12 обычным начертанием. Иначе
// подпись года в 4 pt «ужималась» до 8,6 px, а жирный заголовок генерации
// мерился нежирным и переносился на легенду.
const scaleRuns = (paragraphs, scale) => paragraphs.map((paragraph) => paragraph.runs
  .map((run) => ({ ...run, sz: Number(((run.sz || 12) * Math.min(1, scale)).toFixed(2)) })));

const unsized = (run) => {
  if (!run || typeof run !== 'object') return run;
  const { sz, ...rest } = run;
  return rest;
};
const withoutSizes = (value) => (Array.isArray(value) ? value : [value]).map((paragraph) => {
  if (Array.isArray(paragraph)) return paragraph.map(unsized);
  if (paragraph && typeof paragraph === 'object' && Array.isArray(paragraph.runs)) {
    return { ...paragraph, runs: paragraph.runs.map(unsized) };
  }
  return paragraph;
});

// Название страны на слайде (фигура country): часть заголовка дашборда до
// двоеточия («КЕНИЯ: …» → «КЕНИЯ»). Заголовок уже переведён на язык слайда,
// а у страны без формулировки bindings.js ставит «НАЗВАНИЕ: ».
const countryRuns = (value) => {
  const first = (Array.isArray(value) ? value : [value])[0];
  const runs = Array.isArray(first) ? first : [first];
  const text = (run) => (run && typeof run === 'object' ? run.t || '' : String(run ?? ''));
  const name = runs.map(text).join('').split(':')[0].trim();
  const style = runs.find((run) => run && typeof run === 'object');
  return [[style ? { ...style, t: name } : name]];
};

const fitText = (element, value) => {
  if (!element.text) return value;
  const merged = applyContent(element, { text: { [element.id]: value } }).text.paragraphs;
  const scale = fitScale(merged, element.box, element.text.pad);
  return scale < 1 ? scaleRuns(merged, scale) : value;
};

// Карточки портов. В шаблоне слайда они собраны по-разному: у port_1
// «Доля…» и «Основные товары:» слиты в один абзац, а в данных дашборда
// четыре абзаца и шесть прогонов маркеров. Поэтому каждая карточка
// раскладывается по образцу port_2 (как данные), кегли — слайда, а не
// дашборда (явные 10,67 у маркеров в данных — кегль листа), рамка port_1 —
// шириной port_2. У третьей карточки места в шаблоне только на две строки:
// название и доли, как у Танги в образце.
const PORT_ICONS = {
  port_1_card: 'Рисунок 55',
  port_2_card: 'Рисунок 3618',
  port_3_card: 'Рисунок 3621',
};

const stripSize = (value) => (Array.isArray(value) ? value : [value]).map((paragraph) => {
  const runs = Array.isArray(paragraph) ? paragraph : [paragraph];
  return runs.map((run) => {
    if (!run || typeof run !== 'object') return run;
    const { sz, ...rest } = run;
    return rest;
  });
});

const portCard = (element, value) => {
  const name = nameOf(element.id);
  const pattern = slideElement('port_2_card');
  let paragraphs = stripSize(value);
  if (name === 'port_3_card') paragraphs = paragraphs.slice(0, element.text.paragraphs.length);
  const layout = name === 'port_3_card' || !pattern
    ? element
    : { ...element, text: { ...element.text, paragraphs: pattern.text.paragraphs } };
  const box = name === 'port_1_card' && pattern
    ? [element.box[0], element.box[1], pattern.box[2], element.box[3]]
    : element.box;
  const merged = applyContent(layout, { text: { [element.id]: paragraphs } }).text.paragraphs;
  return { box, text: scaleRuns(merged, fitScale(merged, box, element.text.pad)) };
};

// Правая колонка — три направления напротив трёх рядов графиков. У каждого
// в шаблоне заголовок направления (жирный); если под ним есть фигура
// текста, туда идёт подтема «Подтема: пояснение». В шаблоне без текста
// заголовок стоит по центру своего ряда. Стили берутся из шаблона, сюда
// приходят только слова.
export const DIRECTION_SLOTS = [
  { title: 'p1-TextBox 105', text: 'p1-TextBox 107' },
  { title: 'p1-TextBox 108', text: 'p1-TextBox 109' },
  { title: 'p1-TextBox 110', text: 'p1-TextBox 111' },
];
export const DIRECTION_IDS = DIRECTION_SLOTS.flatMap((slot) => [slot.title, slot.text]);
export const DIRECTION_MIN = 2;
// направлений не больше трёх — по одному на ряд графиков слева
export const DIRECTION_MAX = 3;
// Линии рядов (px слайда, по шаблону): над первым рядом, между рядами и
// под последним. Слот направления не заходит за линию своего ряда.
const COLUMN_TOP = 136;
export const ROW_LINES = [310, 487, 664];

const DIRECTIONS = (() => {
  const byItem = new Map();
  (reference.directions || []).forEach((direction) => {
    (direction.items || []).forEach((item) => {
      byItem.set(item.title, { direction: direction.title, ...item });
    });
  });
  return byItem;
})();

export const directionGroups = () => reference.directions || [];

// направление (из 9), к которому относится суб-направление; у самого
// направления — оно же
export const directionOf = (title) => (DIRECTIONS.get(title) || {}).direction || title;

// Тема страны — направление справочника (без суб-направлений). Старый
// выбор суб-направлениями читается через directionOf.
const GROUP_TITLES = new Set((reference.directions || []).map((direction) => direction.title));
export const isDirection = (title) => GROUP_TITLES.has(title);

// выбор → направления по порядку, без повторов и незнакомых
export const toDirections = (titles) => (titles || []).map(directionOf)
  .filter((title, index, list) => isDirection(title) && list.indexOf(title) === index);

const slotElement = (id) => slideSheet().elements.find((element) => element.id === id);

// Кегль, жирность и шрифт — из шаблона: по ним же меряется высота,
// а жирный заголовок переносится раньше обычного.
const runStyle = (element) => {
  const run = ((((element.text || {}).paragraphs || [])[0] || {}).runs || [])[0] || {};
  return { sz: run.sz || 12, b: run.b, font: run.font };
};

// Слова направления — на языке слайда; ключ выбора остаётся русским.
const directionDraft = (choice, titleElement, textElement) => {
  const item = { ...itemLabel(choice), direction: directionLabel(choice.direction) };
  return {
    title: [[{ t: item.direction, ...runStyle(titleElement) }]],
    // по-французски перед двоеточием неразрывный пробел
    text: textElement ? [[{
      t: item.details ?`${item.title}${slideText(': ', ': ', ' : ')}${item.details}` : item.title,
      ...runStyle(textElement),
    }]] : null,
  };
};

// Колонка раскладывается так, как её собрал бы PowerPoint: рамки шаблона —
// размеры под текст образца, поэтому высота считается по тексту. Заголовок
// стоит на месте шаблона (у верха своего ряда), текст — под ним с отбивкой
// шаблона. Если текст не влезает до линии следующего ряда (у последнего —
// до низа слайда), кегль всей колонки ужимается одинаково: соседние блоки
// разного размера читались бы как вставки из разных документов.
const COLUMN_MIN_SCALE = 0.62;
const COLUMN_STEP = 0.01;
const LINE_GAP = 8;            // от текста до линии следующего ряда, px
const COLUMN_BOTTOM_GAP = 14;  // от последнего блока до края слайда, px
const NEXT_MIN_HEIGHT = 24;    // место под «+ Добавить направление»
// Запас по ширине строки: браузер и PowerPoint переносят чуть раньше
// замера (строка в 321 px при месте 320,7 уходила на следующую).
const WIDTH_SLACK = 1;

// Высота текста меряется тем кеглем, которым он будет нарисован: ужатый
// кегль округляется до сотых (scaleParagraphs), а строка, впритык
// влезавшая при неокруглённом, при округлённом переносилась.
const blockHeight = (element, draft, scale) => {
  const text = element.text || {};
  const [left = 0, top = 0, right = 0, bottom = 0] = text.pad || [];
  const indents = (text.paragraphs || []).map((paragraph) => paragraph.marginLeft || 0);
  const width = element.box[2] - left - right - WIDTH_SLACK;
  return top + bottom + paragraphsHeight(scaleParagraphs(draft, scale), width, indents, 1);
};

// Нижняя граница слота i: линия следующего ряда, у последнего — низ слайда.
const slotLimit = (index) => (index < ROW_LINES.length
  ? ROW_LINES[index] - LINE_GAP
  : slideLanguage().slideLayout.h - COLUMN_BOTTOM_GAP);

// Ряд колонки i между линиями: [верх, низ].
const rowBand = (index) => [index ? ROW_LINES[index - 1] : COLUMN_TOP,
  index < ROW_LINES.length ? ROW_LINES[index] : slideLanguage().slideLayout.h];

// Рамки и тексты выбранных направлений плюс место под следующее.
// blocks: [{ index, title: {id, box, text}, text: {id, box, text}, box }].
export const directionLayout = (directions) => {
  const picked = toDirections(directions).slice(0, DIRECTION_MAX)
    .map((title) => ({ direction: title, title }));
  const slots = DIRECTION_SLOTS.map((slot) => ({
    ...slot, titleElement: slotElement(slot.title), textElement: slotElement(slot.text),
  }));
  const blocks = picked.map((choice, index) => {
    const slot = slots[index];
    if (!slot || !slot.titleElement) return null;
    // отбивка между заголовком и текстом — как в шаблоне
    const gap = slot.textElement ? Math.max(0, slot.textElement.box[1]
      - (slot.titleElement.box[1] + slot.titleElement.box[3])) : 0;
    return {
      index, slot, gap, draft: directionDraft(choice, slot.titleElement, slot.textElement),
    };
  }).filter(Boolean);

  const arrange = (scale) => blocks.map((block) => {
    const { slot } = block;
    const [tx, ty, tw] = slot.titleElement.box;
    const th = blockHeight(slot.titleElement, block.draft.title, scale);
    if (!slot.textElement) {
      const [top, bottom] = rowBand(block.index);
      const y = top + (bottom - top - th) / 2;
      return { block, title: [tx, y, tw, th], text: null, bottom: y + th };
    }
    const [xx, , xw] = slot.textElement.box;
    const y = ty + th + block.gap * scale;
    const h = blockHeight(slot.textElement, block.draft.text, scale);
    return {
      block, title: [tx, ty, tw, th], text: [xx, y, xw, h], bottom: y + h,
    };
  });
  const fits = (items) => items.every((item) => item.bottom <= slotLimit(item.block.index) + 0.5);
  let scale = 1;
  while (scale - COLUMN_STEP >= COLUMN_MIN_SCALE - 1e-9 && !fits(arrange(scale))) {
    scale = Number((scale - COLUMN_STEP).toFixed(2));
  }

  const placed = arrange(scale).map(({ block, title, text }) => {
    const last = text || title;
    const left = Math.min(title[0], last[0]);
    const right = Math.max(title[0] + title[2], last[0] + last[2]);
    return {
      index: block.index,
      title: { id: block.slot.title, box: title, text: scaleParagraphs(block.draft.title, scale) },
      text: text && { id: block.slot.text, box: text, text: scaleParagraphs(block.draft.text, scale) },
      box: [left, title[1], right - left, last[1] + last[3] - title[1]],
    };
  });

  // Место под следующее направление — напротив следующего ряда, от верха
  // его слота до линии ряда за ним (без текста — весь ряд между линиями).
  let next = null;
  const free = slots[blocks.length];
  if (blocks.length < DIRECTION_MAX && free && free.titleElement) {
    const [x, , w] = free.titleElement.box;
    const top = free.textElement ? free.titleElement.box[1] : rowBand(blocks.length)[0] + LINE_GAP;
    const limit = slotLimit(blocks.length);
    if (top + NEXT_MIN_HEIGHT <= limit) next = [x, top, w, limit - top];
  }
  return { scale, blocks: placed, next };
};

// Контент страны, переложенный на ключи слайда.
// Какие блоки стоят на слайде и где, решают ряды (slideRows.js): здесь
// только содержимое фигур страны и то, что не показывается никогда.
// Места в мире у «Добывающего сектора» стоят напротив полос графика. В
// шаблоне их десять, по полосам образца; у страны полос столько, сколько
// ресурсов, и полосы шире. Место i встаёт на середину полосы i, лишние
// снимаются. Область полос — по местам шаблона (первое и последнее).
const RANK_IDS = Array.from({ length: 10 }, (_, index) => `p1-top_com_${index + 1}_rank`);
const alignRanks = (country, out) => {
  const rows = ((((country && country.charts) || {})['p1-top_com_chart'] || {}).categories || []).length;
  const ranks = RANK_IDS.map((id) => slideSheet().elements.find((element) => element.id === id));
  if (!rows || ranks.some((element) => !element)) return;
  const center = (element) => element.box[1] + element.box[3] / 2;
  const band = (center(ranks[ranks.length - 1]) - center(ranks[0])) / (ranks.length - 1);
  const top = center(ranks[0]) - band / 2;
  const own = (band * ranks.length) / rows;
  ranks.forEach((element, index) => {
    if (index >= rows) {
      out.hidden.push(element.id);
      return;
    }
    const [x, , w, h] = element.box;
    out.boxes[element.id] = [x, top + own * (index + 0.5) - h / 2, w, h];
  });
};

export const slideContent = (country, directions) => {
  const out = {
    text: {}, charts: {}, images: {}, tables: {}, boxes: {}, hidden: [],
  };
  if (!country) return out;

  // Направления: выбранные встают в слоты по порядку со своими рамками
  // (directionLayout), лишние слоты снимаются. Кегль у колонки один:
  // соседние блоки разного размера читались бы как вставки из разных
  // документов (то же правило у карточек проектов листа 3).
  const column = directionLayout(directions);
  column.blocks.forEach((block) => [block.title, block.text].filter(Boolean).forEach(({ id, box, text }) => {
    out.text[id] = text;
    out.boxes[id] = box;
  }));
  DIRECTION_IDS.forEach((id) => {
    if (!out.text[id]) out.hidden.push(id);
  });
  const agro = agroSlideChart(country, slideElement('agro_chart'));

  slideSheet().elements.forEach((element) => {
    if (SKIP.has(nameOf(element.id))) {
      out.hidden.push(element.id);
      return;
    }
    // Картинки шаблона слайда лежат в своей папке: отрисовка по
    // умолчанию ищет их в /sheet, а там файлы дашборда с теми же именами.
    if (element.kind === 'image' && (element.image || {}).src) {
      const file = element.image.svg || element.image.src;
      out.images[element.id] = { url: `${process.env.PUBLIC_URL || ''}/slide/${file}` };
    } else if (element.kind === 'image' && (element.image || {}).svg) {
      out.images[element.id] = {
        url: `${process.env.PUBLIC_URL || ''}/slide/${element.image.svg}`,
      };
    }
    const source = sourceFor(element.id);
    if (!source) return;
    const name = nameOf(element.id);
    ['text', 'charts', 'images', 'tables'].forEach((part) => {
      let value = country[part] ? country[part][source] : undefined;
      if (value === undefined) return;
      // пустая карточка порта снимается вместе со своим якорем
      if (part === 'text' && PORT_ICONS[name]) {
        if (!plainText(value)) {
          out.hidden.push(element.id, `p1-${PORT_ICONS[name]}`);
          return;
        }
        const card = portCard(element, value);
        out.text[element.id] = card.text;
        if (card.box !== element.box) out.boxes[element.id] = card.box;
        return;
      }
      if (part === 'charts' && name === 'agro_chart') value = agro;
      // Шкала графика из дашборда — по правилу дашборда: в шаблоне слайда
      // граница оси прибита под страну-образец (население — до 25 млн), а в
      // дашборде ось автоматическая. Иначе у Эритреи (6 млн) столбцы лежали
      // на дне шкалы до 24. Правило то же в выгрузке (exportPptx.js).
      if (part === 'charts' && value && value.valMax === undefined
        && element.chart?.axis?.valMax !== undefined
        && (DASHBOARD_CHARTS.get(source)?.axis?.valMax === undefined || AUTO_AXIS.has(name))) {
        value = { ...value, valAuto: true };
      }
      // Карта на слайде растянута по рамке, как картинка в шаблоне
      // (stretch без сохранения пропорций): рамка выше, чем у дашборда,
      // и легенда стоит вплотную к её низу. Пропорции дашборда (aspect)
      // здесь вписали бы карту с пустой полосой над легендой.
      if (part === 'images' && nameOf(element.id) === 'map') {
        value = { ...value, aspect: null };
      }
      // Кегль — слайда: явный кегль в контенте подогнан под рамку дашборда
      // (у комментариев 12 px) и перебивал бы оформление шаблона слайда.
      // Текст страны длиннее образца — ужимаем кегль под рамку слайда.
      if (part === 'text' && name === 'country') value = countryRuns(value);
      const total = name === 'food_africa_total' || name === 'food_country_total';
      out[part][element.id] = part === 'text'
        ? (total ? withoutSizes(value) : fitText(element, withoutSizes(value))) : value;
    });
    if ((country.hidden || []).includes(source)) out.hidden.push(element.id);
  });
  alignRanks(country, out);
  return out;
};

// Графики слайда после подстановки данных — то, чего нет в данных
// дашборда, но есть в шаблоне слайда. Цвета рядов — как в дашборде.

// Ручная рамка области генерации в шаблоне задана без подписей оси, а
// PowerPoint поджимает область вместе с ними («100%» справа, строка меток
// снизу) к краю диаграммы: на 4,05 px влево и 0,77 px вверх (замерено
// по его рендеру; от данных не зависит — шкала всегда 0–100%).
const GENERATION_PLOT = { x: 0.0379, y: 0.39144 };

// Деления оси у PowerPoint короче, чем у recharts по умолчанию (6 px).
const AXIS_TICKS = {
  generation_chart: { valTickSize: 3, valTickMargin: 4 },
  agro_chart: { valTickSize: 3.5, valTickMargin: 6 },
};

export const slideChart = (element) => {
  if (element.kind !== 'chart' || !element.chart) return element;
  const name = nameOf(element.id);
  let { chart } = element;

  if (name === 'generation_chart' && chart.plot) {
    chart = { ...chart, plot: { ...chart.plot, ...GENERATION_PLOT } };
  }
  if (AXIS_TICKS[name]) chart = { ...chart, ...AXIS_TICKS[name] };

  // легенда над полосами — раскладкой PowerPoint, без ужатия кегля
  const legend = chart.legend || {};
  if (chart.barDir === 'bar' && legend.box && legend.box.y < 0.5 && chart.series) {
    const deleted = new Set(legend.deleted || []);
    const names = chart.series
      .map((series, index) => (deleted.has(index) ? '' : String(series.name || '').trim()))
      .filter(Boolean);
    const plan = legendPlan(names, (legend.font || {}).sz || 8, legend.box.w * element.box[2]);
    if (plan) chart = { ...chart, legend: { ...legend, ppt: plan } };
  }
  return chart === element.chart ? element : { ...element, chart };
};
