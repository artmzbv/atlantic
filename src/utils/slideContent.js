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
  fitScale, legendPlan, measure, paragraphsHeight, scaleParagraphs,
} from './slideFit';
import slideLayout from '../data/slide/layout.json';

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

// Фигуры, которые автор назвал по-своему: заголовок страны и карта
// инфраструктуры. Остальное сходится по имени само. null — у фигуры
// источника нет: безымянные «TextBox N» слайда совпадали по имени с
// чужими фигурами дашборда («Железные дороги» ← «Баланс товаров и услуг»).
const MANUAL = {
  // карта на слайде одна, а в дашборде их три: берём инфраструктурную
  map: 'p2-infra_map',
  // длина сети и место в Африке стояли цифрами Танзании у всех стран
  'TextBox 27': 'p2-rail_km',
  'TextBox 45': 'p2-rail_km_rank',
  // рубрики и заголовки блоков — статика шаблона
  'TextBox 25': null,
  'TextBox 3': null,
  'TextBox 62': null,
  // год доступа к электричеству — тот же, что под плиткой дашборда
  'TextBox 193': 'p1-TextBox 3588',
  // «Доля домохозяйств, готовящих на угле, дровах или навозе» — та же
  // доля, что в запасной плитке дашборда (metrics_el_alt)
  text_box: 'p1-poll_fuels_hh',
  // вместо места по потерям — среднее по Африке, как на листе дашборда
  // (AVERAGES ниже)
  el_losses_rank: null,
};

// Значения, которые слайд показывает, хотя на листе дашборда фигура снята:
// запасная плитка там стоит только вместо пустой, а на слайде своя
// плитка «Доля домохозяйств…» есть у каждой страны.
const SHOWN_ANYWAY = new Set(['p1-poll_fuels_hh']);

// Фигура слайда → статичное среднее по Африке с листа дашборда: на месте
// места в рейтинге. Число — кеглем места, подпись — кеглем года.
const AVERAGES = {
  el_losses_rank: { source: 'p1-el_losses_africa', caption: 'el_losses_year' },
};

// Хвост, который шаблон слайда пишет после значения дашборда:
// в дашборде место — «16/54», на слайде — «16/54 в Африке».
const SUFFIX = {
  'TextBox 45': ' в Африке',
  el_rank: ' в Африке',
  el_firms_rank: ' в Африке',
};

// Подписи городов на карте нарисованы под страну-образец (Танзания):
// у остальных стран они указывают в пустое место, поэтому снимаются.
const SKIP = new Set([
  'TextBox 6', 'TextBox 13',
  'Прямоугольник 10', 'Прямоугольник 10#2',
  'Равнобедренный треугольник 13', 'Равнобедренный треугольник 13#2',
]);

const IDS = dashboardIds();

const sourceFor = (id) => {
  const name = nameOf(id);
  return name in MANUAL ? MANUAL[name] : IDS.get(name);
};

// Блоки направлений оформлены одинаково — по dir_2 шаблона: ширина рамки,
// поля, отбивка под заголовком и отступ маркера. В шаблоне у dir_1 рамка
// шире и отбивки нет, у dir_3 и dir_4 маркер отодвинут дальше (30 px против
// 18), и блоки напротив рядов выглядели разнобоем. Место (x, y) у каждого
// своё. Выгрузка оформляет так же (exportSlide.js).
export const DIRECTION_STYLE = 'p1-dir_2';
let sheet = null;
export const slideSheet = () => {
  if (sheet) return sheet;
  const source = slideLayout.sheets[0];
  const pattern = source.elements.find((element) => element.id === DIRECTION_STYLE);
  sheet = !pattern ? source : {
    ...source,
    elements: source.elements.map((element) => (
      DIRECTION_SLOTS.includes(element.id) && element.id !== DIRECTION_STYLE
        ? {
          ...element,
          box: [element.box[0], element.box[1], pattern.box[2], element.box[3]],
          text: pattern.text,
        }
        : element)),
  };
  return sheet;
};

export const slideSize = () => ({ w: slideLayout.w, h: slideLayout.h });

// Блоки шаблона слайда, под которые у страны может не быть данных: у стран
// без моря нет портов, у 17 стран нет ж/д, у Эритреи и Экваториальной
// Гвинеи нет данных ФАО. key — фигура, по данным которой это видно. Такой
// блок не ставится в ряд, а не стоит пустой рамкой под рубрикой. Состав
// блоков (какие фигуры переносятся) — SLIDE_ITEMS в slideRows.js; плитку
// «Готовят на угле…» (данных нет вовсе) снимает ENERGY_TILES там же.
const BLOCKS = [
  { id: 'ports', key: 'port_1_card' },
  { id: 'rails', key: 'TextBox 27' },
  { id: 'el_access', key: 'el_access' },
  { id: 'el_firms', key: 'el_firms' },
  { id: 'el_losses', key: 'el_losses_year' },
  { id: 'cooking', key: 'text_box' },
  { id: 'generation', key: 'generation_chart' },
  { id: 'agro', key: 'agro_chart' },
];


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
  if ((country.hidden || []).includes(source) && !SHOWN_ANYWAY.has(source)) return false;
  if (((country.charts || {})[source]) === null) return false;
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

// Правая колонка: фигуры dir_1…dir_4 сверху вниз. Направление идёт
// первым абзацем (в шаблоне жирный 16), суб-направление с расшифровкой —
// вторым (обычный 14 с маркером). Стили берутся из шаблона по номеру
// абзаца, сюда приходят только слова.
export const DIRECTION_SLOTS = ['p1-dir_1', 'p1-dir_2', 'p1-dir_3', 'p1-dir_4'];
export const DIRECTION_MIN = 2;
// направлений не больше трёх — по одному на ряд графиков слева
export const DIRECTION_MAX = 3;
// Рубрики рядов графиков (серые плашки с названием направления), сверху
// вниз. Ряды раскладывает slideRows.js, а направление i встаёт напротив
// рубрики ряда i.
export const ROW_HEADERS = ['p1-TextBox 129', 'p1-TextBox 3', 'p1-TextBox 128'];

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

// направление (из 9), к которому относится суб-направление
export const directionOf = (title) => (DIRECTIONS.get(title) || {}).direction || title;

// есть ли такое суб-направление в справочнике
export const isDirection = (title) => DIRECTIONS.has(title);

const slotElement = (id) => slideSheet().elements.find((element) => element.id === id);

// Абзацы направления под рамку слота. Раскладка — по структуре шаблона,
// а не по номерам: у dir_1 два абзаца, у dir_2…dir_4 между заголовком и
// суб-направлением стоит пустая отбивка. Заголовок идёт в первый абзац,
// суб-направление — в абзац с маркером, отбивки остаются пустыми.
// Если расшифровка длинная, кегль всех абзацев ужимается вместе — иначе
// заголовок окажется мельче подписи или наоборот.
const directionDraft = (item, element) => {
  const template = (element.text || {}).paragraphs || [];
  // кегль, жирность и шрифт — из шаблона: по ним же меряется высота
  // блока, а жирный заголовок переносится раньше обычного
  const style = (index) => {
    const run = ((template[index] || {}).runs || [])[0] || {};
    return { sz: run.sz || 12, b: run.b, font: run.font };
  };
  const bulleted = template.findIndex((paragraph, index) => index > 0 && paragraph.bullet);
  const detailAt = bulleted > 0 ? bulleted : Math.max(template.length - 1, 1);
  const draft = template.map((paragraph, index) => {
    if (index === 0) return [{ t: item.direction, ...style(0) }];
    if (index === detailAt) return [{ t: `${item.title}: ${item.details}`, ...style(index) }];
    // отбивка: невидимый знак держит строку кегля конца абзаца (5 pt);
    // пустой прогон браузер схлопнул бы в ноль
    return [{
      t: '\u200B', sz: paragraph.endSz || style(detailAt).sz, font: style(detailAt).font,
    }];
  });
  if (!template.length) {
    draft.push([{ t: item.direction, sz: 12 }], [{ t: `${item.title}: ${item.details}`, sz: 12 }]);
  }
  return draft;
};

// Колонка направлений раскладывается так, как её собрал бы PowerPoint.
// У dir_1…dir_4 в шаблоне «подгонять размер фигуры под текст»: рамка
// обнимает текст, кегль остаётся 16/14 pt. Рамки в шаблоне — размеры под
// текст образца; у другого текста они другие, и вписывать новый текст
// в старую рамку значило бы мельчить кегль. Поэтому высота блока
// считается по его тексту.
// Блок направления стоит напротив своего ряда графиков: середина первой
// строки заголовка — на уровне середины рубрики ряда, так связь видна
// сразу. Если блок не влезает до блока следующего ряда (до низа dir_4 —
// последний), кегль всей колонки ужимается одинаково; если не влезает и
// мельче всего — блок сдвигается вниз, но не наезжает на соседа.
// Последнему блоку колонка отдаёт место почти до низа слайда: в шаблоне
// dir_4 кончается на 24 px выше края, и одно длинное третье направление
// иначе мельчило бы всю колонку, хотя места под ним хватает.
const COLUMN_MIN_SCALE = 0.62;
const COLUMN_STEP = 0.01;
const BLOCK_GAP = 12;          // наименьший просвет между блоками, px
const COLUMN_BOTTOM_GAP = 14;  // от последнего блока до края слайда, px
const TITLE_LINE = 1.2;        // строка заголовка, доля кегля (как в замерах)
const NEXT_MIN_HEIGHT = 24;    // место под «+ Добавить направление»
// Запас по ширине строки: браузер и PowerPoint переносят чуть раньше
// замера (строка в 321 px при месте 320,7 уходила на следующую). Больше
// не нужно: 3 px заставляли резервировать лишнюю строку и мельчить колонку.
const WIDTH_SLACK = 1;

const columnFrame = () => {
  const boxes = DIRECTION_SLOTS.map((id) => (slotElement(id) || {}).box).filter(Boolean);
  if (!boxes.length) return null;
  const gaps = boxes.slice(1).map((box, index) => box[1] - (boxes[index][1] + boxes[index][3]));
  return {
    top: boxes[0][1],
    bottom: Math.max(...boxes.map(([, y, , h]) => y + h)),
    gap: gaps.length ? Math.max(0, Math.min(...gaps)) : 0,
  };
};

// Высота блока меряется тем кеглем, которым он будет нарисован: ужатый
// кегль округляется до сотых (scaleParagraphs), а заголовок, впритык
// влезавший в строку при неокруглённом, при округлённом переносился.
const blockHeight = (element, draft, scale) => {
  const text = element.text || {};
  const [left = 0, top = 0, right = 0, bottom = 0] = text.pad || [];
  const indents = (text.paragraphs || []).map((paragraph) => paragraph.marginLeft || 0);
  const width = element.box[2] - left - right - WIDTH_SLACK;
  return top + bottom + paragraphsHeight(scaleParagraphs(draft, scale), width, indents, 1);
};

// Уровень ряда i — середина его рубрики; без рубрики в шаблоне — null.
const rowLevel = (index) => {
  const header = slotElement(ROW_HEADERS[index]);
  return header ? header.box[1] + header.box[3] / 2 : null;
};

// Верх блока, при котором середина первой строки заголовка — на уровне.
const titleTop = (element, level, scale) => {
  const text = element.text || {};
  const [, padTop = 0] = text.pad || [];
  const run = (((text.paragraphs || [])[0] || {}).runs || [])[0] || {};
  return level - padTop - ((run.sz || 12) * scale * TITLE_LINE) / 2;
};

// Рамки и тексты выбранных направлений плюс место под следующее.
export const directionLayout = (directions) => {
  const frame = columnFrame();
  if (!frame) return { scale: 1, blocks: [], next: null };
  const picked = (directions || []).map((title) => DIRECTIONS.get(title)).filter(Boolean)
    .slice(0, DIRECTION_MAX);
  const blocks = [];
  DIRECTION_SLOTS.forEach((id, index) => {
    const element = slotElement(id);
    if (element && index < picked.length) {
      blocks.push({ id, element, draft: directionDraft(picked[index], element) });
    }
  });

  // Раскладка при данном кегле: блок — на уровне своего ряда, а если
  // предыдущий до него не кончился — сразу под ним.
  const arrange = (scale) => {
    let bottom = -Infinity;
    return blocks.map((block, index) => {
      const level = rowLevel(index);
      const want = level === null ? frame.top : titleTop(block.element, level, scale);
      const y = Math.max(want, bottom + BLOCK_GAP);
      const h = blockHeight(block.element, block.draft, scale);
      bottom = y + h;
      return {
        block, y, h, want,
      };
    });
  };
  const bottomLimit = Math.max(frame.bottom, slideLayout.h - COLUMN_BOTTOM_GAP);
  const fits = (items) => items.every((item) => item.y <= item.want + 0.5)
    && (!items.length || items[items.length - 1].y + items[items.length - 1].h
      <= bottomLimit + 0.5);
  let scale = 1;
  while (scale - COLUMN_STEP >= COLUMN_MIN_SCALE - 1e-9 && !fits(arrange(scale))) {
    scale = Number((scale - COLUMN_STEP).toFixed(2));
  }

  const items = arrange(scale);
  const placed = items.map(({ block, y, h }) => {
    const [x, , w] = block.element.box;
    return { id: block.id, box: [x, y, w, h], text: scaleParagraphs(block.draft, scale) };
  });

  const nextSlot = blocks.length < DIRECTION_MAX ? slotElement(DIRECTION_SLOTS[blocks.length]) : null;
  let next = null;
  if (nextSlot) {
    // Место под следующее направление — напротив следующего ряда, до
    // уровня ряда за ним (у последнего — до низа колонки), и на блок
    // выше не наезжает.
    // Если блоки выше заняли всё до низа, места нет — и кнопки тоже.
    const [x, , w] = nextSlot.box;
    const index = blocks.length;
    const level = rowLevel(index);
    const last = items[items.length - 1];
    const after = last ? last.y + last.h + BLOCK_GAP : frame.top;
    const top = Math.max(level === null ? after : titleTop(nextSlot, level, scale), after);
    const below = rowLevel(index + 1);
    const limit = index + 1 < DIRECTION_MAX && below !== null
      ? Math.max(titleTop(nextSlot, below, scale) - BLOCK_GAP, top + NEXT_MIN_HEIGHT)
      : bottomLimit;
    if (top + NEXT_MIN_HEIGHT <= Math.min(limit, slideLayout.h)) {
      next = [x, top, w, Math.min(limit, slideLayout.h) - top];
    }
  }
  return { scale, blocks: placed, next };
};

// Среднее по Африке с листа дашборда (статичный текст шаблона) кеглями
// слайда: число — как место в рейтинге, подпись — как год. Рамка
// тянется вправо ровно под подпись в одну строку, но не дальше колонки
// направлений: в рамке места «Среднее по Африке в 2023 г.» разъехалась
// бы на четыре строки, а «г.» легло бы на заголовок генерации.
const COLUMN_GAP = 4;
const averageWidth = (element, line, size) => {
  const pad = (element.text || {}).pad || [0, 0, 0, 0];
  const limit = Math.min(...DIRECTION_SLOTS
    .map((id) => (slotElement(id) || {}).box)
    .filter(Boolean)
    .map((box) => box[0])) - COLUMN_GAP - element.box[0];
  let needed = limit;
  try {
    needed = pad[0] + measure(line, `${size}px Arial`) + pad[2] + 2;
  } catch (error) {
    // без canvas (тесты) — до колонки направлений
  }
  return Math.max(element.box[2], Math.min(needed, limit));
};
const averageText = ({ source, caption }) => {
  const sheetElement = (sheetLayout.sheets[0].elements || []).find((item) => item.id === source);
  const paragraphs = ((sheetElement || {}).text || {}).paragraphs || [];
  const lines = paragraphs.map((paragraph) => paragraph.runs.map((run) => run.t).join('').trim())
    .filter(Boolean);
  if (!lines.length) return null;
  const captionElement = slideElement(caption);
  const captionSize = (((((captionElement || {}).text || {}).paragraphs || [])[0] || {}).runs || [])
    .map((run) => run.sz).find(Boolean);
  return {
    text: [[lines[0]], ...lines.slice(1).map((line) => [captionSize ? { t: line, sz: captionSize } : line])],
    box: (element) => [element.box[0], element.box[1],
      averageWidth(element, lines.slice(1).join(' '), captionSize || 6.67), element.box[3]],
  };
};

// Значение плитки → место справа от него: «100%» шире рамки значения и
// слипалось с местом («100%39/54»). Широкому значению место отодвигается.
const SLIDE_VALUE_RANK = {
  el_access: 'el_rank',
  el_firms: 'el_firms_rank',
  el_losses: 'el_losses_rank',
};
const SLIDE_VALUE_GAP = 6;
const valueRankBoxes = (out) => {
  const boxes = {};
  Object.entries(SLIDE_VALUE_RANK).forEach(([valueName, rankName]) => {
    const value = slideElement(valueName);
    const rank = slideElement(rankName);
    if (!value || !rank || !value.text || !rank.text || !out.text[value.id]) return;
    const shown = plainText(out.text[value.id]);
    const run = (value.text.paragraphs[0] || { runs: [] }).runs[0] || {};
    let width = 0;
    try {
      width = measure(shown, `${run.b ? 'bold ' : ''}${run.sz || 12}px ${run.font || 'Arial'}`);
    } catch (error) {
      return;   // без canvas (тесты) мерить нечем
    }
    const rankBox = out.boxes[rank.id] || rank.box;
    const left = value.box[0] + value.text.pad[0] + width + SLIDE_VALUE_GAP - rank.text.pad[0];
    if (left > rankBox[0]) {
      const shift = left - rankBox[0];
      boxes[rank.id] = [left, rankBox[1], Math.max(rankBox[2] - shift, 1), rankBox[3]];
    }
  });
  return boxes;
};

// Контент страны, переложенный на ключи слайда.
// Какие блоки стоят на слайде и где, решают ряды (slideRows.js): здесь
// только содержимое фигур страны и то, что не показывается никогда.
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
  column.blocks.forEach(({ id, box, text }) => {
    out.text[id] = text;
    out.boxes[id] = box;
  });
  DIRECTION_SLOTS.forEach((id) => {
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
    const average = AVERAGES[nameOf(element.id)];
    if (average) {
      const value = averageText(average);
      if (value) {
        out.text[element.id] = value.text;
        out.boxes[element.id] = value.box(element);
      }
      return;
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
      // «≈» шаблона — отдельный прогон шрифтом Aptos: значение страны
      // точное и встаёт во второй прогон, арийский, как у соседних плиток
      if (part === 'text' && name === 'text_box') value = [['', plainText(value)]];
      const tail = SUFFIX[nameOf(element.id)];
      if (part === 'text' && tail) {
        const flat = value.map((paragraph) => (Array.isArray(paragraph) ? paragraph : [paragraph]));
        value = [[...(flat[0] || []), tail], ...flat.slice(1)];
      }
      // Карта на слайде растянута по рамке, как картинка в шаблоне
      // (stretch без сохранения пропорций): рамка выше, чем у дашборда,
      // и легенда стоит вплотную к её низу. Пропорции дашборда (aspect)
      // здесь вписали бы карту с пустой полосой над легендой.
      if (part === 'images' && nameOf(element.id) === 'map') {
        value = { ...value, aspect: null };
      }
      // текст страны длиннее образца: ужимаем кегль под рамку слайда
      out[part][element.id] = part === 'text' ? fitText(element, value) : value;
    });
    if ((country.hidden || []).includes(source) && !SHOWN_ANYWAY.has(source)) {
      out.hidden.push(element.id);
    }
  });
  Object.assign(out.boxes, valueRankBoxes(out));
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
