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
  COLUMN_TOP, COLUMN_X, EVEN_COLUMN_WIDTH, PORTS_HEIGHT, PORTS_WIDTH, ROW_LINES, borrowedRubric, directionOf, inDigitRegion, sideLegendWidth, slideSheet,
} from './slideContent';
import { legendPlan, measure, textHeight } from './slideFit';
import { slidePieNeedsGrid } from './sheetChart';
import { slideLayouts } from "./slideLayout";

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
    // своей половины у дорог и ж/д нет: в «Связанности и логистике» слева
    // направо ж/д, дороги, порты (решение автора, 2026-10-20; leftFirst)
    group: 'roads',
    anchor: 'roads_title',
    block: 'roads',
    replaces: 'sheet:roads',
  },
  {
    key: 'slide:rails',
    title: 'Железные дороги',
    width: 'half',
    // источник базы транспортных сетей (map_source#2 в шаблоне) — в блоке
    // ж/д, под ним: по левому краю заголовка, первой строкой вровень с
    // примечанием «Автодорог» (решение автора, 2026-10-20); в рамку блока
    // не входит (extras) и переносится по ширине места (placeExtras)
    names: ['map_source'],
    extras: ['map_source'],
    extrasLevel: 'slide:roads',
    group: 'rails',
    anchor: 'rail_title',
    block: 'rails',
    replaces: 'sheet:rails',
    // у стран без своих данных о ж/д — блок шаблона rails_alt, у островных —
    // «Межостровная связанность» (alts)
    alts: ['slide:rails_alt', 'slide:islands'],
  },
  {
    // Железные дороги текстом в слайдовом оформлении (2026-10-21): группа
    // rails_alt шаблона вместо текстовых альтернатив дашборда
    // (rails_alt_mali и др.) — текст страны в две колонки (railsAlt в
    // slideContent.js). В списке графиков не стоит.
    key: 'slide:rails_alt',
    title: 'Железные дороги',
    width: 'half',
    group: 'rails_alt',
    anchor: 'rails_alt_title',
    block: 'rails_alt',
    // в ряду — последним, справа (решение автора, 2026-10-21; lastInRow)
    lastInRow: true,
  },
  {
    // Межостровная связанность у островных стран (шаблон автора,
    // 2026-10-21): фигуры шаблона без группы — как группа rails_alt_islands
    // дашборда (подпись числа островов, таблица долей населения, текст).
    // Встаёт вместо «Железных дорог», в ряду — последним, как ж/д текстом.
    // В списке графиков не стоит.
    key: 'slide:islands',
    title: 'Межостровная связанность',
    width: 'half',
    names: ['islands_title', 'islands_text_1', 'rails_alt_islands_pop_share', 'isl_text'],
    anchor: 'islands_title',
    block: 'islands',
    lastInRow: true,
  },
  {
    // Порты в слайдовом оформлении (2026-10-20): в шаблоне группа без
    // имени — состав по группе ports_title; якоря нет, блок встаёт левым
    // верхним углом рамки (заголовок «Порты»)
    key: 'slide:ports',
    title: 'Порты',
    width: 'half',
    outer: 'ports_title',
    // рамки карточек — не шире половины ряда (slideContent.js, portCard):
    // рамка блока считается по ним же, и блок встаёт в кегле шаблона
    maxWidth: PORTS_WIDTH,
    maxHeight: PORTS_HEIGHT,
    block: 'ports',
    replaces: 'sheet:ports',
    // у страны без моря встаёт её блок «Выходы к портам» (alts)
    alts: ['slide:ports_alt'],
  },
  {
    // Выходы к портам у стран без моря в слайдовом оформлении (2026-10-21):
    // группа sheet_ports шаблона, как ports_alt на дашборде. В списке
    // графиков не стоит — встаёт вместо «Портов», когда у страны их нет.
    key: 'slide:ports_alt',
    title: 'Порты',
    width: 'half',
    group: 'sheet_ports',
    anchor: 'TextBox 49',
    block: 'ports_alt',
    // без карты рамки — по ширине колонки (corridorWidth): блок в кегле шаблона
    evenWidth: true,
  },
  {
    // Структура экономики в слайдовом оформлении (шаблон автора,
    // 2026-10-21): группа str_econ_group вместо блока дашборда — подпись
    // «Услуги» над группой услуг (slideContent.js, strEconLabel), подписи
    // ячеек по словам; в выгрузке мозаика — фигурами по раскладке веба
    // (exportSlide.js, treemapShapes): PowerPoint рвал подписи посреди слов
    key: 'slide:str_econ',
    title: 'Структура экономики',
    width: 'half',
    group: 'str_econ_group',
    anchor: 'str_econ_title',
    block: 'str_econ',
    replaces: 'sheet:str_econ',
  },
  {
    // Импорт в слайдовом оформлении (2026-10-20): половинный блок шаблона
    // вместо половинного блока дашборда; широкий импорт дашборда — тот же
    // блок (same), на слайде стоит один из них
    key: 'slide:import_half',
    title: 'Импорт',
    width: 'half',
    group: 'sheet_import_half',
    anchor: 'import_subtitle',
    block: 'import',
    replaces: 'sheet:import_half',
    same: 'sheet:import',
  },
  {
    // Ключевые инвесторы в слайдовом оформлении (2026-10-20): половинный
    // блок шаблона вместо блока дашборда
    key: 'slide:investors',
    title: 'Ключевые инвесторы',
    width: 'half',
    group: 'sheet_investors',
    anchor: 'investors_title',
    block: 'investors',
    replaces: 'sheet:investors',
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
    // своей половины у образования и населения нет: в «Человеке» слева
    // направо население, образование, здравоохранение (решение автора,
    // 2026-10-20; leftFirst)
    outer: true,
    anchor: 'edu_title',
    block: 'edu',
    replaces: 'sheet:edu',
  },
  {
    key: 'slide:pop',
    title: 'Население',
    width: 'half',
    group: 'pop',
    anchor: 'pop_title',
    block: 'pop',
    replaces: 'sheet:pop',
    // без карты уже становится график, а не весь блок (narrowCharts)
    evenWidth: true,
  },
  {
    key: 'slide:digit',
    title: 'Цифровая экономика',
    width: 'full',
    // в шаблоне без группы — состав по области (slideContent.js, DIGIT_REGION)
    region: 'digit',
    // запасные плитки лежат над блоком: «Активные пользователи соц. сетей»
    // встаёт на место плитки с показателем старше 2020 г. (digitTiles),
    // «Платформа госуслуг» — на место ЦОДов, если их 0 (groupAlts)
    alt: ['metrics_23', 'metrics_dpi'],
    // красная точка столицы в легенде карты у Сейшел (лежит за краем
    // слайда; встаёт на место «Овал 110» — countryTweaks в slideContent.js):
    // в состав блока входит, в рамку — нет (spares)
    names: ['Овал 110_seychelles'],
    spares: ['Овал 110_seychelles'],
    anchor: 'digital_title',
    block: 'digit',
    replaces: 'sheet:digital',
    // при графиках вместо карты занимает все три колонки ряда, место слева
    // тоже (решение автора, 2026-10-20): spanLayout
    span: true,
    // карта кабелей уже в блоке — отдельной картой на место слева не встаёт
    covers: ['sheet:digital_map'],
  },
  {
    // Финансы и темпы роста ВВП в слайдовом оформлении (2026-10-20):
    // блоки шаблона слайда вместо блоков дашборда; в шаблоне «Финансы»
    // слева, «ВВП» справа.
    key: 'slide:debt',
    title: 'Финансы: внешний долг',
    width: 'half',
    // своей половины у финансов и ВВП нет: в «Финансах для развития
    // и инвестиций» слева направо ВВП, финансы, инвесторы (решение автора,
    // 2026-10-20; leftFirst)
    group: 'debt',
    anchor: 'debt_title',
    block: 'debt',
    replaces: 'sheet:debt',
  },
  {
    key: 'slide:gdp',
    title: 'Темпы роста ВВП',
    width: 'half',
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
    // без карты панель показателей — вправо, вровень с блоками колонки
    // (placeShift)
    shiftPanel: true,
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
    // без карты уже становится график, а не весь блок (narrowCharts)
    evenWidth: true,
    // у стран с одним видом добычи (Чад, Южный Судан, Лесото, Эсватини) —
    // их блок шаблона top_com_alt (alts)
    alts: ['slide:top_com_alt'],
  },
  {
    // Добывающий сектор стран с одним видом добычи в слайдовом оформлении
    // (2026-10-21): группа top_com_alt шаблона вместо альтернатив
    // дашборда (top_com_alt_south_sudan и др.) — доля и место в мире,
    // текст и источник (topComAlt в slideContent.js). В списке графиков не
    // стоит — встаёт вместо «Добывающего сектора», когда у страны его нет.
    key: 'slide:top_com_alt',
    title: 'Добывающий сектор',
    width: 'half',
    group: 'top_com_alt',
    anchor: 'top_com_subtitle',
    block: 'top_com_alt',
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
    // без карты рамка графика — по колонке (slideContent.js, agroHalfChart)
    evenWidth: true,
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
    // без карты фон — до правого края места (placePanel)
    stretchPanel: true,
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
// запасные группы блока: одна (строкой) или несколько
const altsOf = (item) => [].concat(item.alt || []);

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
  if (item.region === 'digit') elements.filter(inDigitRegion).forEach(add);
  altsOf(item).forEach((alt) => {
    elements.filter((element) => (element.groupPath || []).includes(alt)).forEach(add);
  });
  // outer: true — состав по внешней группе якоря; строка — по группе фигуры
  // с этим именем (у «Портов» группа без имени, якорь — рамка блока)
  const outerName = typeof item.outer === 'string' ? item.outer : item.outer && item.anchor;
  if (outerName) {
    const anchor = elements.find((element) => baseName(element.id) === outerName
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
  const [dx, dy, dw = 0, dh = 0] = moves.get(key);
  const [x, y, w, h] = element.box;
  return { ...element, box: [x + dx, y + dy, w + dw, h + dh] };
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
// Названия графиков берутся из русского справочника.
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
    title: (section.title),
    items: items.map((item) => ({ ...item, title: (item.title) })),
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

// Блок, который у страны встаёт последним в ряду (lastInRow): ж/д
// текстом у стран без своих данных — справа, после дорог и портов.
const isLast = (key, missing) => Boolean(key && (placedItem(key, missing) || {}).lastInRow);
const lastInRow = (keys, missing) => (keys.length === 2 && isLast(keys[0], missing) && keys[1]
  ? [keys[1], keys[0]]
  : keys);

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
      keys = lastInRow(homeSides(defaults(category, used, missing)), missing);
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
// Без карты — три колонки одной ширины с равными промежутками, от левого
// края карты до правого края полос (решение автора, 2026-10-20): место
// слева и две половины ряда. С картой половины — как в шаблоне (HALVES).
const COLUMN_GAP = 24;
const COLUMN_WIDTH = EVEN_COLUMN_WIDTH;
const COLUMNS = [0, 1, 2].map((index) => MAP_FRAME[0] + index * (COLUMN_WIDTH + COLUMN_GAP));
// Направления, где широкий блок ряда при графиках вместо карты стоит на
// двух левых колонках, а «место слева» — справа (решение автора,
// 2026-10-20: в «Доступной энергии» энергетика слева, «Добывающий сектор»
// справа). Ряды таких направлений с широким блоком.
const FULL_LEFT = new Set(['Доступная энергия и энергетическая безопасность']);
const fullLeftRows = (rows) => new Set((rows || [])
  .filter((row) => FULL_LEFT.has(row.category) && (chartItem(row.keys[0]) || {}).width === 'full'
    && !(chartItem(row.keys[0]) || {}).span)
  .map((row) => row.index));

// Ряды, блок которых при графиках вместо карты занимает и место слева
// (span: «Цифровая экономика»).
export const spanRows = (rows) => new Set((rows || [])
  .filter((row) => (chartItem(row.keys[0]) || {}).span)
  .map((row) => row.index));
// rows — ряды слайда: место слева ряда с блоком на три колонки не рисуется
export const leftPlaces = (keys, rows) => {
  const spanned = spanRows(rows);
  const right = fullLeftRows(rows);
  return ROWS.map((row, index) => ({
    part: 0,
    key: (keys && keys[index]) || null,
    box: [COLUMNS[right.has(index) ? 2 : 0], row.top, COLUMN_WIDTH, row.height],
    left: index,
    even: true,
  })).filter((place) => !spanned.has(place.left));
};
// «ряд» для места слева: один половинный график, без направления;
// custom — места выбраны вручную (в списке есть «Вернуть по умолчанию»)
export const leftRow = (index, key, custom = false) => ({
  index: LEFT_ROW_BASE + index, left: index, title: null, category: null, keys: [key || null], custom,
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

// Половинный вариант графика: сам он, если половинный, иначе его
// половинный двойник (тот же блок, same) — шаблонный главнее дашбордного.
const halfOf = (key) => {
  const item = chartItem(key);
  if (!item) return null;
  if (item.width === 'half') return item;
  const own = sameKey(key);
  return [...ITEMS.values()].find((other) => other.width === 'half' && sameKey(other.key) === own) || null;
};

// Места слева по умолчанию: месту ряда N — самый подходящий его
// направлению половинный график (по порядку привязки к направлению), под
// который у страны есть данные и которого ещё нет на слайде; не нашлось —
// по другим направлениям слайда. Направлений нет — места пустые.
// skip — ряды, место слева которых занял блок на три колонки (spanRows).
export const defaultLeft = (rows, missing, skip = new Set()) => {
  const keys = (rows || []).flatMap((row) => row.keys).filter(Boolean);
  const used = new Set([
    ...keys,
    ...keys.flatMap((key) => (chartItem(key) || {}).covers || []),
  ].map(sameKey));
  const categories = (rows || []).map((row) => row.category);
  // Два прохода: сначала каждое место берёт график своего направления,
  // потом пустые добираются из остальных. В один проход место ряда без
  // своего графика забирало чужой нужный ряду ниже: у Эритреи «Порты»
  // уходили к продовольствию, а у логистики вставали аэропорты.
  const take = (category) => {
    for (const key of directionCharts(category)) {
      const item = halfOf(key);
      if (item && itemAvailable(item, missing) && !used.has(sameKey(item.key))) {
        used.add(sameKey(item.key));
        return item.key;
      }
    }
    return null;
  };
  const left = ROWS.map((_, index) => (skip.has(index) || !categories[index]
    ? null : take(categories[index])));
  return left.map((key, index) => {
    if (key || skip.has(index)) return key;
    for (const category of categories.filter((_, other) => other !== index).filter(Boolean)) {
      const found = take(category);
      if (found) return found;
    }
    return null;
  });
};

const LOGISTICS = 'Связанность и логистика';

// Направления, у которых при графиках вместо карты графики идут слева
// направо в порядке направления: первый — на месте слева, за ним — ряд
// («Связанность и логистика»: ж/д, дороги, порты; «Финансы для развития
// и инвестиций»: ВВП, финансы, инвесторы; «Человек»: население,
// образование, здравоохранение — решение автора, 2026-10-20).
// Ряд без правки из двух половин, место слева (по умолчанию или ручное) —
// из того же направления; иначе — как есть.
const LEFT_FIRST = new Set([LOGISTICS, 'Финансы для развития и инвестиций', 'Человек']);
const leftFirst = (rows, left, missing) => {
  const next = [...left];
  const shifted = rows.map((row) => {
    const key = next[row.index];
    const own = new Set(directionCharts(row.category).map(sameKey));
    const halves = row.keys.length === 2
      && row.keys.every((item) => (chartItem(item) || {}).width === 'half');
    // блок «последним в ряду» (ж/д текстом, острова) уходит вправо и при
    // ручном выборе: место слева и ряд одного направления, остальные два
    // — в своём порядке (решение автора, 2026-10-21; у Ливии ж/д стояли
    // на месте слева по выбору)
    const trio = [key, ...row.keys];
    const last = trio.find((item) => isLast(item, missing));
    const ours = (item) => own.has(sameKey(LEGACY_KEYS[item] || item));
    if (row.custom && key && halves && last && trio[2] !== last && trio.every(ours)) {
      const sorted = [...trio.filter((item) => item !== last), last];
      next[row.index] = sorted[0];
      return { ...row, keys: [sorted[1], sorted[2]] };
    }
    if (!LEFT_FIRST.has(row.category) || row.custom || !key || !halves || !own.has(sameKey(key))) {
      return row;
    }
    // три графика — по порядку направления, а не по половинам ряда
    const order = directionCharts(row.category).map(sameKey);
    const rank = (item) => {
      if (isLast(item, missing)) return order.length + 1;
      const at = order.indexOf(sameKey(item));
      return at < 0 ? order.length : at;
    };
    const sorted = [...row.keys, key].sort((a, b) => rank(a) - rank(b));
    next[row.index] = sorted[0];
    return { ...row, keys: [sorted[1], sorted[2]] };
  });
  return { rows: shifted, left: next };
};

// Ряды и места слева вместе — общее правило веба, выгрузки и готовности.
// mapChoice (slideChoice.readMap): null — по умолчанию (графики под
// направления: сначала ряды, места слева — из оставшегося), false — карта,
// массив — места выбраны вручную (они главнее рядов). left — ключи мест
// или null, если на месте карта; auto — места подобраны по умолчанию.
export const resolveSlide = (directions, overrides, mapChoice, missing) => {
  if (mapChoice === false) {
    return { rows: resolveRows(directions, overrides, missing), left: null, auto: false };
  }
  // место слева под блоком на три колонки (span) пустое
  const unspan = (rows, left) => {
    const spanned = spanRows(rows);
    return left.map((key, index) => (spanned.has(index) ? null : key));
  };
  if (Array.isArray(mapChoice)) {
    let left = resolveLeft(mapChoice, missing);
    let rows = resolveRows(directions, overrides, missing, left);
    // место слева под блоком на три колонки пустое — его график ряды
    // могут взять сами (иначе он пропадал со слайда и не давал рядам
    // поставить его по умолчанию)
    const spanned = spanRows(rows);
    if (left.some((key, index) => key && spanned.has(index))) {
      left = unspan(rows, left);
      rows = resolveRows(directions, overrides, missing, left);
    }
    // то, что уже входит в блок ряда (карта кабелей в «Цифровой
    // экономике», covers), отдельно на место слева не встаёт
    const covered = new Set(rows.flatMap((row) => row.keys).filter(Boolean)
      .flatMap((key) => (chartItem(key) || {}).covers || []).map(sameKey));
    left = unspan(rows, left).map((key) => (key && covered.has(sameKey(key)) ? null : key));
    // порядок направления слева направо — и при ручном выборе мест
    return { ...leftFirst(rows, left, missing), auto: false };
  }
  const rows = resolveRows(directions, overrides, missing);
  return { ...leftFirst(rows, defaultLeft(rows, missing, spanRows(rows)), missing), auto: true };
};

// Места ряда: занятые графиками и свободные под «+ добавить».
// left — места слева (графики вместо карты): блок на три колонки (span)
// тогда занимает ряд от левого края карты.
export const rowPlaces = (row, left) => {
  const { top, height } = ROWS[row.index];
  // без карты (left) — равные колонки; блок тогда встаёт по месту, а не
  // на своё место в шаблоне (even, placeLayout)
  const even = Boolean(left);
  // широкий блок ряда из FULL_LEFT — на двух левых колонках (место слева
  // тогда справа, leftPlaces)
  const fullLeft = even && fullLeftRows([row]).has(row.index);
  const full = even
    ? (fullLeft
      ? [COLUMNS[0], top, COLUMNS[1] + COLUMN_WIDTH - COLUMNS[0], height]
      : [COLUMNS[1], top, AREA_RIGHT - COLUMNS[1], height])
    : [AREA_LEFT, top, AREA_WIDTH, height];
  const half = (part) => (even
    ? [COLUMNS[1 + part], top, COLUMN_WIDTH, height]
    : [HALVES[part][0], top, HALVES[part][1], height]);
  const head = chartItem(row.keys[0]);
  if (head && head.span && left) {
    return [{
      part: 0, key: head.key, box: [MAP_FRAME[0], top, AREA_RIGHT - MAP_FRAME[0], height], full: true, span: true,
    }];
  }
  if (head && head.width === 'full') {
    return [{ part: 0, key: head.key, box: full, full: true, even }];
  }
  if (!row.keys.some(Boolean)) return [{ part: 0, key: null, box: full, full: true, even }];
  return [0, 1].map((part) => ({ part, key: row.keys[part] || null, box: half(part), even }));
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
    cache.set(page, sheetElements(page, country, country, slideLayouts().sheetLayout) || []);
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
// Блок на три колонки (span: «Цифровая экономика» при графиках вместо
// карты, решение автора 2026-10-20). Заголовок, карта кабелей и легенда
// стоят в левой колонке от левого края карты, в размерах шаблона; серая
// панель плиток растягивается на две правые колонки, а колонки плиток
// встают поровну по её ширине — каждая колонка переезжает целиком, место
// в рейтинге остаётся рядом со значением. remap(id, рамка) — рамка фигуры
// в координатах шаблона после раскладки (веб — placeView, выгрузка —
// exportSlide.js); рамка блока bbox — уже по разложенным фигурам.
const SPAN_COLUMN_GAP = 60;   // левый край дальше от начала колонки — новая колонка
const spanLayout = (item, place, framed, bbox, ids) => {
  const anchor = (anchorOf(item) || {}).box || bbox;
  const x0 = place.box[0] - (anchor[0] - bbox[0]);
  const y0 = place.box[1] - (anchor[1] - bbox[1]);
  const area = (box) => box[2] * box[3];
  const panel = framed.filter((element) => element.kind === 'shape')
    .reduce((best, element) => (!best || area(element.box) > area(best.box) ? element : best), null);
  let remap = (id, box) => box;
  if (panel) {
    const [px, py, , ph] = panel.box;
    const inPanel = (box) => box[0] + box[2] / 2 > px && box[1] + box[3] / 2 > py
      && box[1] + box[3] / 2 < py + ph;
    const starts = [];
    framed.filter((element) => element !== panel && inPanel(element.box))
      .map((element) => element.box[0]).sort((a, b) => a - b)
      .forEach((left) => {
        if (!starts.length || left - starts[starts.length - 1] > SPAN_COLUMN_GAP) starts.push(left);
      });
    // края панели на слайде — края двух правых колонок, в координатах шаблона
    const left = COLUMNS[1] - x0 + bbox[0];
    const right = AREA_RIGHT - x0 + bbox[0];
    const pad = starts.length ? starts[0] - px : 0;
    const column = (right - left - 2 * pad) / Math.max(starts.length, 1);
    remap = (id, box) => {
      if (id === panel.id) return [left, py, right - left, ph];
      if (!starts.length || !inPanel(box)) return box;
      let at = 0;
      starts.forEach((start, index) => { if (box[0] >= start - 1) at = index; });
      return [box[0] + left + pad + at * column - starts[at], box[1], box[2], box[3]];
    };
  }
  const moved = union(framed.map((element) => remap(element.id, element.box)));
  return {
    source: 'slide', item, ids, bbox: moved, scale: 1, home: false, remap,
    x: x0 + (moved[0] - bbox[0]), y: y0 + (moved[1] - bbox[1]),
  };
};

// Фигуры extras блока шаблона (источник под ж/д): по левому краю
// заголовка, верх текста — на уровне нижнего текста блока extrasLevel
// (примечание «Автодорог») от его заголовка, ширина — до правого края
// места. Рамки — в координатах шаблона блока, как у remap.
const placeExtras = (layout, item, place) => {
  const extras = (item.extras || []);
  if (!extras.length || !layout || layout.source !== 'slide') return layout;
  const anchor = anchorOf(item);
  const other = item.extrasLevel && chartItem(item.extrasLevel);
  const otherAnchor = other && anchorOf(other);
  const note = other && slideSheet().elements
    .filter((element) => (SLIDE_MEMBERS.get(other.key) || []).includes(element.id) && element.kind === 'text')
    .reduce((low, element) => (!low || element.box[1] > low.box[1] ? element : low), null);
  if (!anchor) return layout;
  const pad = (element, index) => (((element && element.text) || {}).pad || [])[index] || 0;
  const level = note && otherAnchor ? note.box[1] + pad(note, 1) - otherAnchor.box[1] : null;
  const kinds = new Map(slideSheet().elements.map((element) => [element.id, element]));
  const base = layout.remap || ((id, box) => box);
  const remap = (id, box) => {
    const element = kinds.get(id);
    if (!element || !extras.includes(baseName(id))) return base(id, box);
    const x = anchor.box[0] + pad(anchor, 0) - pad(element, 0);
    const y = level === null ? box[1] : anchor.box[1] + level / layout.scale - pad(element, 1);
    const right = layout.bbox[0] + (place.box[0] + place.box[2] - layout.x) / layout.scale;
    return [x, y, Math.min(box[2], right - x), box[3]];
  };
  return { ...layout, remap };
};

// Фон блока (самая большая плашка) у блоков с stretchPanel без карты —
// до правого края места: у «Электроэнергии» на двух левых колонках фон
// кончается вровень с блоками над ней и под ней (решение автора,
// 2026-10-20). Рамка — в координатах шаблона блока, как у remap.
// Правый край фона — правый край блока под ним во второй колонке (у
// Буркина-Фасо — голубая плашка комментария «Продовольствия и воды»), без
// ряда снизу — блока над ним; нет и его — край места (решение автора,
// 2026-10-21). Плашка соседа важнее края его текста: у Египта снизу
// «Автодороги», чей край — конец строки примечания, а сверху голубая
// плашка продовольствия — фон кончается вровень с ней; у ЮАР она через
// ряд — ищется ближайшая по рядам (решение автора, 2026-10-21).
// context — ряды и места слева слайда.
const PLATE_MIN = 40;
const plateEdge = (layout) => {
  const remap = layout.remap || ((id, box) => box);
  const edges = slideSheet().elements
    .filter((element) => layout.ids.has(element.id) && element.kind === 'shape' && element.fill
      && element.box[2] >= PLATE_MIN && element.box[3] >= PLATE_MIN)
    .map((element) => {
      const box = remap(element.id, element.box);
      return layout.x + (box[0] + box[2] - layout.bbox[0]) * layout.scale;
    });
  return edges.length ? Math.max(...edges) : null;
};
const neighbourEdge = (row, context, args, column = COLUMNS[1]) => {
  if (!context || !context.rows) return null;
  // ряды по удалённости: сначала соседние (нижний раньше верхнего)
  const order = context.rows.filter((item) => item.index !== row.index)
    .sort((a, b) => Math.abs(a.index - row.index) - Math.abs(b.index - row.index) || b.index - a.index);
  const blocks = order.map((other) => {
    const spot = rowPlaces(other, context.left)
      .find((place) => Math.abs(place.box[0] - column) < 1 && place.key);
    const layout = spot && placeBlockLayout({
      place: spot, row: other, country: args.country, sheetCache: args.sheetCache, missing: args.missing,
    });
    return layout ? { layout, near: Math.abs(other.index - row.index) === 1 } : null;
  }).filter(Boolean);
  for (const { layout } of blocks) {
    const edge = layout.source === 'slide' ? plateEdge(layout) : null;
    if (edge !== null) return edge;
  }
  const near = blocks.find((block) => block.near);
  return near ? near.layout.x + near.layout.bbox[2] * near.layout.scale : null;
};

const placePanel = (layout, item, place, row, args) => {
  if (!item.stretchPanel || !place.even || !layout || layout.source !== 'slide') return layout;
  const members = slideSheet().elements.filter((element) => layout.ids.has(element.id));
  const area = (element) => element.box[2] * element.box[3];
  const panel = members.filter((element) => element.kind === 'shape')
    .reduce((best, element) => (!best || area(element) > area(best) ? element : best), null);
  if (!panel) return layout;
  const edge = neighbourEdge(row, args.context, args) ?? (place.box[0] + place.box[2]);
  const right = layout.bbox[0] + (edge - layout.x) / layout.scale;
  const base = layout.remap || ((id, box) => box);
  const remap = (id, box) => (id === panel.id
    ? [box[0], box[1], Math.max(10, right - box[0]), box[3]]
    : base(id, box));
  return { ...layout, remap };
};

// Панель показателей блока на две колонки (туризм) — вправо, пока её
// правый край не встанет вровень с плашкой блока той же колонки над или
// под ней (или с краем места): у Эфиопии панель кончалась на 32 px левее
// голубой плашки воды (решение автора, 2026-10-21). Двигаются панель и
// всё, что на ней; кольцо слева стоит у края колонки.
const placeShift = (layout, item, place, row, args) => {
  if (!item.shiftPanel || !place.even || !layout || layout.source !== 'slide') return layout;
  const members = slideSheet().elements.filter((element) => layout.ids.has(element.id));
  const area = (element) => element.box[2] * element.box[3];
  const panel = members.filter((element) => element.kind === 'shape' && element.fill)
    .reduce((best, element) => (!best || area(element) > area(best) ? element : best), null);
  if (!panel) return layout;
  const base = layout.remap || ((id, box) => box);
  const [px, py, pw, ph] = base(panel.id, panel.box);
  const page = (x) => layout.x + (x - layout.bbox[0]) * layout.scale;
  const middle = page(px + pw / 2);
  const column = [...COLUMNS].reverse().find((x) => x <= middle) ?? COLUMNS[0];
  const placeRight = place.box[0] + place.box[2];
  const edge = Math.min(neighbourEdge(row, args.context, args, column) ?? placeRight, placeRight);
  const dx = (edge - page(px + pw)) / layout.scale;
  if (dx <= 0.5) return layout;
  const inside = new Set(members.filter((element) => {
    const [x, y, w, h] = base(element.id, element.box);
    return x >= px - 1 && x + w <= px + pw + 1 && y >= py - 1 && y + h <= py + ph + 1;
  }).map((element) => element.id));
  const remap = (id, box) => {
    const moved = base(id, box);
    return inside.has(id) ? [moved[0] + dx, moved[1], moved[2], moved[3]] : moved;
  };
  return { ...layout, remap };
};

// Надпись ужатого блока, которой кегль поднят до 4 pt (withTextFloor), —
// шире на столько же, на сколько вырос кегль, но не дальше соседней фигуры
// справа в её строке и края плашки: у «Здравоохранения» подпись «среднее
// по Африке южнее Сахары в 2024 г.» в 4 pt шла в три строки, «г.» — одна.
const placeTextRoom = (layout) => {
  if (!layout || layout.source !== 'slide' || layout.scale >= 0.999) return layout;
  const members = slideSheet().elements.filter((element) => layout.ids.has(element.id));
  const base = layout.remap || ((id, box) => box);
  const boxes = new Map(members.map((element) => [element.id, base(element.id, element.box)]));
  const panels = members.filter((element) => element.kind === 'shape' && element.fill);
  const wide = new Map();
  members.forEach((element) => {
    if (element.kind !== 'text' || !element.text || element.id === titleId(layout)) return;
    const sizes = element.text.paragraphs.flatMap((paragraph) => (paragraph.runs || [])
      .filter((run) => String(run.t || '').trim()).map((run) => run.sz || 12));
    if (!sizes.length) return;
    // источник — в кегле шаблона (на 1 / масштаб крупнее ужатого), прочее —
    // до порога 4 pt
    const grow = Math.max(TEXT_MIN / (Math.min(...sizes) * layout.scale),
      isSourceElement(element) ? 1 / layout.scale : 1);
    if (grow <= 1.01) return;
    const [x, y, w, h] = boxes.get(element.id);
    const panel = panels
      .map((other) => boxes.get(other.id))
      .filter(([px, py, pw, ph]) => px <= x && px + pw >= x + w && py <= y && py + ph >= y + h)
      .sort((a, b) => a[2] * a[3] - b[2] * b[3])[0];
    // до соседа доходит текст, а не рамка: поле справа может лечь на
    // соседнюю фигуру (у подписи средних «Здравоохранения» — на пунктир
    // между колонками), иначе в 4 pt подпись шла в три строки вместо двух
    const padRight = ((element.text.pad || [])[2]) || 0;
    const limit = Math.min(
      panel ? panel[0] + panel[2] - 2 : Infinity,
      ...members.filter((other) => other !== element && !panels.includes(other))
        .map((other) => boxes.get(other.id))
        .filter(([ox, oy, ow, oh]) => ox >= x + w - 0.5 && oy < y + h && oy + oh > y)
        .map(([ox]) => ox - 1 + padRight),
    );
    const width = Math.min(w * grow, Number.isFinite(limit) ? limit - x : w * grow);
    if (width > w + 0.5) wide.set(element.id, width);
  });
  if (!wide.size) return layout;
  const remap = (id, box) => {
    const moved = base(id, box);
    return wide.has(id) ? [moved[0], moved[1], Math.max(moved[2], wide.get(id)), moved[3]] : moved;
  };
  return { ...layout, remap };
};

// Блок дашборда — по строкам соседа по ряду (решение автора, 2026-10-21):
// у Экваториальной Гвинеи «Сельское хозяйство» (импорт продовольствия,
// производство культур) стоит рядом с её «Продовольствием»; подзаголовок,
// график и источник встают вровень с подзаголовком, подписями графиков и
// источником соседа, график — до источника, источник — в одну строку.
// Сдвиги — moves блока (веб и выгрузка, applyMoves).
const SHEET_ALIGN = {
  agro_alt_equatorial_guinea: {
    neighbour: 'slide:food_alt_gnq',
    info: ['agro_alt_equatorial_guinea_info', 'food_title_alt_equatorial_guinea'],
    chart: ['agro_alt_equatorial_guinea_graph', 'food_info_alt_equatorial_guinea'],
    source: ['agro_alt_equatorial_guinea_source', 'food_source'],
  },
};
const alignSheet = (layout, row, args) => {
  if (!layout || layout.source !== 'sheet' || !args.context) return layout;
  const group = Object.keys(SHEET_ALIGN)
    .find((name) => layout.elements.some((element) => (element.groupPath || []).includes(name)));
  if (!group) return layout;
  const rule = SHEET_ALIGN[group];
  // место слева (без карты) живёт в своём ряду (leftRow) — сосед в ряду
  // того же уровня
  const real = row && row.left !== undefined && row.left !== null
    ? (args.context.rows || []).find((item) => item.index === row.left) : row;
  if (!real || !ROWS[real.index]) return layout;
  const spot = rowPlaces(real, args.context.left).find((place) => place.key
    && placedItem(place.key, args.missing)?.key === rule.neighbour);
  const other = spot && placeBlockLayout({
    place: spot, row: real, country: args.country, sheetCache: args.sheetCache, missing: args.missing,
  });
  if (!other || other.source !== 'slide') return layout;
  const otherRemap = other.remap || ((id, box) => box);
  const pageOf = (name) => {
    const element = slideSheet().elements.find((item) => other.ids.has(item.id) && baseName(item.id) === name);
    if (!element) return null;
    const box = otherRemap(element.id, element.box);
    return other.y + (box[1] - other.bbox[1]) * other.scale;
  };
  const own = (name) => layout.elements.find((element) => nameOf(element.id) === name);
  const toBlock = (page) => (page - layout.y) / layout.scale + layout.bbox[1];
  const moves = new Map(layout.moves || []);
  const [infoName, infoTo] = rule.info;
  const [chartName, chartTo] = rule.chart;
  const [sourceName, sourceTo] = rule.source;
  const info = own(infoName);
  const infoTarget = pageOf(infoTo);
  if (info && infoTarget !== null) moves.set(infoName, [0, toBlock(infoTarget) - info.box[1]]);
  const source = own(sourceName);
  const sourceTarget = pageOf(sourceTo);
  let sourceTop = source ? source.box[1] : null;
  if (source && sourceTarget !== null) {
    sourceTop = toBlock(sourceTarget);
    const width = Math.max(source.box[2], layout.bbox[0] + layout.bbox[2] - source.box[0]);
    moves.set(sourceName, [0, sourceTop - source.box[1], width - source.box[2], 0]);
  }
  const chart = own(chartName);
  const chartTarget = pageOf(chartTo);
  if (chart && chartTarget !== null) {
    const top = toBlock(chartTarget);
    const bottom = sourceTop !== null ? Math.min(chart.box[1] + chart.box[3], sourceTop - 3) : chart.box[1] + chart.box[3];
    const height = Math.max(chart.box[3] * 0.5, bottom - top);
    moves.set(chartName, [0, top - chart.box[1], 0, height - chart.box[3]]);
  }
  if (moves.size === (layout.moves || new Map()).size) return layout;
  const elements = layout.elements.map((element) => moved(element, new Map(
    [...moves].filter(([name]) => name === nameOf(element.id)),
  )));
  return { ...layout, elements, moves, bbox: union([layout.bbox, ...elements.map(drawnBox)]) };
};

// Источник блока дашборда, поднятый до 5 pt (SOURCE_MIN), — не дальше
// соседней фигуры справа: в шаблоне дашборда его рамка уходит под колонку
// подписей, и крупный текст у Джибути («…, JICA Ogata Research Institute»)
// лёг на «На базе находится 117…». Рамка — до соседа, текст переносится.
const sheetSourceRoom = (layout) => {
  if (!layout || layout.source !== 'sheet' || !layout.elements) return layout;
  const moves = new Map(layout.moves || []);
  let changed = false;
  layout.elements.forEach((element) => {
    if (!isSourceElement(element)) return;
    const sizes = element.text.paragraphs.flatMap((paragraph) => (paragraph.runs || [])
      .filter((run) => String(run.t || '').trim()).map((run) => run.sz || 12));
    if (!sizes.length || Math.min(...sizes) * layout.scale >= SOURCE_MIN - 0.01) return;
    const [x, y, w, h] = element.box;
    const limit = Math.min(...layout.elements
      // и тот, что кончается чуть выше: текст подписей у Джибути выходит
      // за низ своей рамки на строку источника
      .filter((other) => other !== element && other.kind !== 'shape'
        && other.box[0] > x + 10 && other.box[0] < x + w
        && other.box[1] < y + h && other.box[1] + other.box[3] > y - 20)
      .map((other) => other.box[0] - 2));
    if (!Number.isFinite(limit) || limit >= x + w) return;
    const name = nameOf(element.id);
    const [dx = 0, dy = 0, dw = 0, dh = 0] = moves.get(name) || [];
    moves.set(name, [dx, dy, dw + (limit - (x + w)), dh]);
    changed = true;
  });
  if (!changed) return layout;
  const elements = layout.elements.map((element) => {
    if (!isSourceElement(element) || !moves.has(nameOf(element.id))) return element;
    const before = (layout.moves && layout.moves.get(nameOf(element.id))) || [];
    const [, , dw = 0] = moves.get(nameOf(element.id));
    const [, , dwBefore = 0] = before;
    const [x, y, w, h] = element.box;
    return { ...element, box: [x, y, w + dw - dwBefore, h] };
  });
  return { ...layout, elements, moves };
};

export const placeLayout = (args) => {
  const item = placedItem(args.place.key, args.missing) || {};
  const layout = placeShift(
    placeTextRoom(placePanel(placeExtras(placeBlockLayout(args), item, args.place), item, args.place, args.row, args)),
    item, args.place, args.row, args,
  );
  // выравнивание по соседу — украшение: сбой в нём не должен ломать слайд
  let aligned = layout;
  try {
    aligned = alignSheet(layout, args.row, args);
  } catch (error) {
    aligned = layout;
  }
  return sheetSourceRoom(aligned);
};

const placeBlockLayout = ({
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
    const spare = (element) => altsOf(item).some((alt) => (element.groupPath || []).includes(alt))
      || (item.extras || []).includes(baseName(element.id))
      || (item.spares || []).includes(baseName(element.id));
    const framed = template.filter((element) => !parked(element.box) && !spare(element));
    // рамки фигур не шире maxWidth от левого края блока (карточки портов)
    const left = Math.min(...(framed.length ? framed : template).map((element) => element.box[0]));
    const top = Math.min(...(framed.length ? framed : template).map((element) => element.box[1]));
    // без карты (even) — по ширине колонки, как карточки в slideContent.js;
    // по высоте — не ниже maxHeight от верха блока (там же)
    const maxWidth = (item.maxWidth || item.evenWidth)
      && (place.even ? COLUMN_WIDTH : item.maxWidth);
    const clamp = (box) => [
      box[0],
      box[1],
      maxWidth ? Math.min(box[2], left + maxWidth - box[0]) : box[2],
      item.maxHeight ? Math.min(box[3], top + item.maxHeight - box[1]) : box[3],
    ];
    const bbox = union((framed.length ? framed : template).map((element) => clamp(element.box)));
    const ids = new Set(template.map((element) => element.id));
    if (place.span && item.span) return spanLayout(item, place, framed, bbox, ids);
    // в родном ряду и на родной половине блок стоит ровно на своём месте
    const home = Boolean(item.home) && !place.even && item.home.row === row.index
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
    const fitW = place.box[2] / (bbox[0] + bbox[2] - anchor[0]);
    const fitH = (place.box[3] - offset) / (bbox[1] + bbox[3] - anchor[1]);
    // Блок шире места ужимается целиком (кегль тоже: текст не налезает),
    // а по высоте его фигуры разносятся до высоты шаблона — низ блока
    // встаёт вровень с соседом по ряду (решение автора, 2026-10-20).
    // Ужатый без этого, он выходил ниже соседа: «Здравоохранение»
    // (361 px) в колонке 303 px — на 0,84 ниже «Образования». Рамки,
    // графики и линии тянутся по высоте, текст и картинки только
    // переезжают (у текста якорь сверху, картинка не сплющивается).
    const scale = Math.min(1, fitW, fitH);
    const stretch = Math.min(1, fitH) / scale;
    if (stretch > 1.001) {
      const kinds = new Map(template.map((element) => [element.id, element.kind]));
      const ay = anchor[1];
      const remap = (id, box) => {
        const kind = kinds.get(id);
        const keep = kind === 'text' || kind === 'image';
        return [box[0], ay + (box[1] - ay) * stretch, box[2], keep ? box[3] : box[3] * stretch];
      };
      const tall = union((framed.length ? framed : template)
        .map((element) => remap(element.id, clamp(element.box))));
      return {
        source: 'slide', item, ids, bbox: tall, scale, home, remap,
        x: place.box[0] - (anchor[0] - tall[0]) * scale,
        y: place.box[1] + offset - (anchor[1] - tall[1]) * scale,
      };
    }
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
    titleId: sheetTitleId(elements, bbox),
  };
};

// Заголовок блока шаблона (якорь) при ужатом блоке остаётся в кегле
// шаблона, как у соседей по ряду (решение автора, 2026-10-20): ужатый
// вместе с блоком, «Добывающий сектор» в колонке выходил на 0,83 мельче.
// Рамка заголовка — тоже в размере шаблона (в координатах блока — делённая
// на масштаб). null — блок не ужат или заголовка нет.
export const titleId = (layout) => {
  if (!layout || layout.source !== 'slide' || layout.home || layout.scale >= 0.999) return null;
  const anchor = layout.item && layout.item.anchor && anchorOf(layout.item);
  return anchor && layout.ids.has(anchor.id) ? anchor.id : null;
};
// Источник блока — в кегле шаблона и на ужатом блоке (решение автора,
// 2026-10-21: у «Здравоохранения» health_source выходил 4,1 pt при 5 pt в
// шаблоне). Рамка — по месту (ширину по тексту даёт placeTextRoom), кегль
// делится на масштаб блока. То же в выгрузке (exportSlide.js, sourceScale).
const SOURCE_TEXT = /^\s*(Источники?|Sources?)\s*:/;
// источник в блоке дашборда на слайде — не мельче 5 pt, как источники
// шаблона слайда (у Чада «Источник: World Mining» выходил 4,1 pt)
export const SOURCE_MIN = 6.67;
export const isSourceElement = (element) => Boolean(element && element.kind === 'text' && element.text
  && (/(^|_)source$/.test(String(element.name || ''))
    || SOURCE_TEXT.test(((element.text.paragraphs || [])[0]?.runs || []).map((run) => run.t || '').join(''))));
const unscaledRuns = (element, scale) => ({
  ...element,
  text: {
    ...element.text,
    paragraphs: (element.text.paragraphs || []).map((paragraph) => ({
      ...paragraph,
      runs: (paragraph.runs || []).map((run) => ({ ...run, sz: (run.sz || 12) / scale })),
    })),
  },
});
const unscaledTitle = (element, scale) => ({
  ...element,
  box: [element.box[0], element.box[1], element.box[2] / scale, element.box[3] / scale],
  text: {
    ...element.text,
    paragraphs: (element.text.paragraphs || []).map((paragraph) => ({
      ...paragraph,
      runs: (paragraph.runs || []).map((run) => ({ ...run, sz: (run.sz || 12) / scale })),
    })),
  },
});

// Кегль легенд ужатого блока: не мельче порога на слайде (legendFloor,
// slideContent.js) — в координатах блока это порог, делённый на масштаб.
// minSz/exactSz — тот же порог для подбора кегля в SheetChart.jsx.
const LEGEND_EDGE = 0.003;   // зазор боковой легенды до края диаграммы
export const withLegendFloor = (view, floor) => {
  if (!view || !floor) return view;
  const scale = view.scale || 1;
  const size = floor.size / scale;
  return {
    ...view,
    elements: view.elements.map((element) => {
      const legend = element.chart && element.chart.legend;
      if (!legend) return element;
      const own = (legend.font && legend.font.sz) || 8;
      const sz = floor.exact ? size : Math.max(own, size);
      // боковая легенда — до правого края диаграммы (так же в выгрузке,
      // exportSlide.js floorLegends): в узкой рамке шаблона подписи в 5 pt
      // рвались посреди слова и наезжали друг на друга
      // боковая легенда — по ширине самого длинного пункта (sideLegendWidth),
      // но не дальше края диаграммы: пункты столбиком, как в шаблоне
      const deletedSide = new Set(legend.deleted || []);
      const sideNames = (element.chart.kind === 'pie' || element.chart.kind === 'doughnut')
        ? (element.chart.categories || [])
        : (element.chart.series || []).filter((_, index) => !deletedSide.has(index))
          .map((series) => series.name);
      const line = element.chart.kind === 'line'
        || (element.chart.series || []).some((series) => series.kind === 'line');
      // легенда круговой колонками по три (в рамку не влезает столбиком,
      // туризм у Эфиопии) — по ширине шаблона: суженная до одного пункта,
      // она теряла пункты в PowerPoint, а в вебе колонки слипались
      const pieGrid = (element.chart.kind === 'pie' || element.chart.kind === 'doughnut')
        && legend.box && element.box
        && slidePieNeedsGrid(sideNames.length, legend.box.h * element.box[3], sz);
      const box = legend.box && legend.pos === 'r' && element.box && !pieGrid
        ? {
          ...legend.box,
          w: Math.min(1 - legend.box.x - LEGEND_EDGE,
            sideLegendWidth(sideNames, sz, line) / element.box[2]),
        }
        : legend.box;
      // раскладка легенды в строку или сеткой — по итоговому кеглю
      let ppt = legend.ppt;
      if (ppt && box && element.box) {
        const deleted = new Set(legend.deleted || []);
        const names = (element.chart.series || [])
          .map((series, index) => (deleted.has(index) ? '' : String(series.name || '').trim()))
          .filter(Boolean);
        // боковая — всегда столбиком (как в шаблоне), верхняя — по месту
        ppt = legend.pos === 'r'
          ? { mode: 'grid', columns: 1, indent: 3.5 }
          : (legendPlan(names, sz, box.w * element.box[2]) || ppt);
      }
      return {
        ...element,
        chart: {
          ...element.chart,
          legend: {
            ...legend,
            box,
            ppt,
            font: { ...legend.font, sz },
            minSz: floor.exact ? 0 : size,
            exactSz: floor.exact ? size : 0,
          },
        },
      };
    }),
  };
};

// Текст слайда — не мельче 4 pt (решение автора, 2026-10-21: «меньше 4
// вообще нигде не должно быть»). Блок уменьшается целиком (scale), поэтому
// порог в координатах блока — 4 pt, делённые на масштаб: у ужатого
// «Здравоохранения» подписи средних шаблонных 4 pt выходили 3,3 pt. То же
// в выгрузке (floorText, exportSlide.js).
export const TEXT_MIN = 5.33;   // 4 pt, px
export const withTextFloor = (view) => {
  if (!view) return view;
  const min = TEXT_MIN / (view.scale || 1);
  let touched = false;
  const elements = view.elements.map((element) => {
    if (!element.text || !element.text.paragraphs) return element;
    let changed = false;
    const paragraphs = element.text.paragraphs.map((paragraph) => {
      const runs = (paragraph.runs || []).map((run) => {
        if (!String(run.t || '').trim() || (run.sz || 12) >= min - 0.005) return run;
        changed = true;
        return { ...run, sz: Number(min.toFixed(3)) };
      });
      return changed ? { ...paragraph, runs } : paragraph;
    });
    if (!changed) return element;
    touched = true;
    return { ...element, text: { ...element.text, paragraphs } };
  });
  return touched ? { ...view, elements } : view;
};

// Ссылки на слайде — обычным текстом (решение автора, 2026-10-21): у
// прогона-ссылки (адрес из данных или розовый подчёркнутый текст шаблона
// дашборда, #AD1B66) снимаются адрес, подчёркивание и цвет — цвет как у
// соседнего текста абзаца. Подчёркнутые подписи шаблона («Топ-3 порта»)
// ссылками не считаются. То же в выгрузке (plainLinks, exportSlide.js).
export const LINK_COLOR = '#AD1B66';
const isLinkRun = (run) => Boolean(run && typeof run === 'object'
  && (run.href || (run.u && String(run.color || '').toUpperCase() === LINK_COLOR)));
export const withPlainLinks = (view) => {
  if (!view) return view;
  let touched = false;
  const elements = view.elements.map((element) => {
    if (!element.text || !element.text.paragraphs) return element;
    let changed = false;
    const paragraphs = element.text.paragraphs.map((paragraph) => {
      const runs = paragraph.runs || [];
      if (!runs.some(isLinkRun)) return paragraph;
      changed = true;
      const plain = runs.find((run) => !isLinkRun(run) && run && run.color);
      const color = plain ? plain.color : '#000000';
      return {
        ...paragraph,
        runs: runs.map((run) => {
          if (!isLinkRun(run)) return run;
          const { href, ...rest } = run;
          return { ...rest, u: false, color };
        }),
      };
    });
    if (!changed) return element;
    touched = true;
    return { ...element, text: { ...element.text, paragraphs } };
  });
  return touched ? { ...view, elements } : view;
};

// Оформление заголовка блока шаблона («Образование»): кегль, жирность, цвет.
export const titleStyle = () => {
  const element = slideSheet().elements.find((item) => item.id === TITLE_STYLE_ID);
  const run = ((((element && element.text) || {}).paragraphs || [])[0] || {}).runs || [];
  const first = run[0] || {};
  return { sz: first.sz || 8.27, b: first.b !== undefined ? first.b : true, color: first.color || '#000000' };
};

// Заголовок блока дашборда («Аэропорты», «Рыболовство», «Железные дороги»
// у стран без ж/д): верхний жирный текст блока в кегле заголовка листа
// (от 12 px). Ужатый вместе с блоком, он выходил 6 pt рядом с 10 pt у
// соседей; на слайде он — заголовком блока шаблона (asTitle, restyleRubrics
// в exportSlide.js).
const sheetTitleId = (elements, bbox) => {
  const runOf = (element) => ((((element.text || {}).paragraphs || [])[0] || {}).runs || [])[0] || {};
  const titles = elements.filter((element) => element.kind === 'text' && element.text
    && (runOf(element).sz || 0) >= 11.9 && runOf(element).b
    && element.box[1] <= bbox[1] + 30);
  const top = titles.reduce((best, element) => (!best || element.box[1] < best.box[1] ? element : best), null);
  return top ? top.id : null;
};

// Рубрика дашборда как заголовок блока шаблона. Кегль — до масштаба блока:
// на слайде он ужимается вместе с блоком и выходит ровно кеглем шаблона.
const asTitle = (element, scale, titleIdOfBlock) => {
  if ((!RUBRIC_IDS.has(element.id) && element.id !== titleIdOfBlock) || !element.text) return element;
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
          ...run, sz: style.sz / scale, b: style.b, color: style.color, u: false,
        })),
      })),
    },
  };
};

// Что рисуется на месте ряда в вебе: раскладка плюс готовые фигуры.
// Группы запасных плиток (госуслуги вместо 0 ЦОДов, соцсети вместо
// устаревших или пустых платежей, «Готовят на загрязняющем топливе») — те
// же, что ALT_GROUPS в exportSlide.js.
const ALT_TILE_GROUPS = new Set(['metrics_dpi', 'metrics_23', 'metrics_el_alt']);

export const placeView = ({
  place, row, slideElements, country, sheetCache, missing, context,
}) => {
  const layout = placeLayout({
    place, row, country, sheetCache, missing, context,
  });
  if (!layout) return null;
  let elements = layout.source === 'slide'
    ? slideElements.filter((element) => layout.ids.has(element.id))
    : layout.elements.map((element) => asTitle(element, layout.scale, layout.titleId));
  // запасные плитки — поверх плашки блока, как в выгрузке (altsToFront в
  // exportSlide.js): в шаблоне их группы лежат раньше плашки, и у Сейшел
  // «Активные пользователи соц. сетей» на месте платежей были ею закрыты
  if (layout.source === 'slide') {
    const spare = (element) => (element.groupPath || []).some((group) => ALT_TILE_GROUPS.has(group));
    elements = [...elements.filter((element) => !spare(element)), ...elements.filter(spare)];
  }
  // блок на три колонки: фигуры на местах раскладки (spanLayout)
  if (layout.remap) {
    elements = elements.map((element) => ({ ...element, box: layout.remap(element.id, element.box) }));
  }
  // заголовок ужатого блока — в кегле шаблона (titleId; то же в выгрузке)
  const title = titleId(layout);
  if (title) {
    elements = elements.map((element) => (element.id === title && element.text
      ? unscaledTitle(element, layout.scale) : element));
  }
  // источник — в кегле шаблона (isSourceElement); в блоке дашборда — не
  // мельче 5 pt
  if (layout.source === 'slide' && layout.scale < 0.999) {
    elements = elements.map((element) => (element.id !== title && isSourceElement(element)
      ? unscaledRuns(element, layout.scale) : element));
  }
  if (layout.source === 'sheet') {
    const min = SOURCE_MIN / layout.scale;
    elements = elements.map((element) => (isSourceElement(element) ? {
      ...element,
      text: {
        ...element.text,
        paragraphs: element.text.paragraphs.map((paragraph) => ({
          ...paragraph,
          runs: (paragraph.runs || []).map((run) => (String(run.t || '').trim() && (run.sz || 12) < min
            ? { ...run, sz: min } : run)),
        })),
      },
    } : element));
  }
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
  const title = (row.category);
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
