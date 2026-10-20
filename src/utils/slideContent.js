// Контент страны для формата слайда.
//
// Слайд — отдельный макет (src/data/slide/layout.json), но данные у него
// те же, что у дашборда: фигуры на слайде названы так же, как в шаблоне
// листов. Поэтому контент не дублируется, а переадресуется по ИМЕНИ
// фигуры: ports_title на слайде получает то же, что p2-ports_title листа.
// Рамки (boxes) не переносятся — геометрия слайда своя.

import sheetLayout from '../data/sheet/layout.json';
import slideLayout from '../data/slide/layout.json';
import reference from '../data/slide/directions.json';
import { applyContent } from './content';
import { TRADE_TOTALS } from './constants/constants';
import {
  fitScale, legendPlan, measure, paragraphsHeight, scaleParagraphs,
} from './slideFit';
import {
  directionLabel, itemLabel, slideLanguage, slideText,
} from './slideLang';
import { GENERATION_HIDDEN_PERCENT, slidePieNeedsGrid, textWidth } from './sheetChart';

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
  // короткие комментарии про еду и воду: колонки food_comment_brief и
  // water_comment_brief, на дашборде своих фигур нет — import_gdp.py
  // кладёт их отдельными id
  // плитки туризма: на дашборде годы и средние по Африке — безымянные
  // фигуры (TOURISM_KPI в import_gdp.py), на слайде автор их назвал
  tour_dir_gdp_year: 'p2-TextBox 10',
  tour_dir_gdp_africa_value: 'p2-TextBox 15',
  tour_dir_gdp_africa_text: 'p2-TextBox 16',
  tour_dir_empl_year: 'p2-TextBox 34',
  tour_dir_empl_africa_value: 'p2-TextBox 18',
  tour_dir_empl_africa_text: 'p2-TextBox 20',
  // год запасной плитки энергетики: в шаблоне дашборда имя poll_fuels_hh_year
  // носит подпись плитки, а год — её тёзка #2
  poll_fuels_hh_year: 'p1-poll_fuels_hh_year#2',
  food_comment_brief: 'p2-food_comment_brief',
  water_comment_brief: 'p2-water_comment_brief',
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

// Группа фигуры дашборда (внешняя именованная) — по ней из тёзок на слайде
// выбирается та, что стоит в том же блоке.
const DASHBOARD_GROUPS = new Map(sheetLayout.sheets
  .flatMap((sheet) => sheet.elements || [])
  .map((element) => [element.id, (element.groupPath || [])[0]]));

// Фигуры, скопированные автором из соседнего блока вместе с именем: у
// источника образования имя pop_source, как у населения, а текст у стран
// свой (p2-edu_source). Чья это фигура, видно по заголовку блока в той же
// группе шаблона (sibling).
// Тёзки в разных блоках слайда, которые показывают одни и те же данные:
// у сельского хозяйства и добывающего сектора на весь ряд (на слайде) и
// на половину ряда (за краем) график и подписи берут данные одной фигуры
// дашборда — иначе данные доставались бы только одному из тёзок.
const SHARED_TWINS = new Set([
  'agro_chart', 'agro_info',
  'top_com_chart', 'top_com_subtitle', 'top_com_source', 'top_com_text',
  ...Array.from({ length: 10 }, (_, index) => `top_com_${index + 1}_rank`),
]);

const RENAMED = [
  { name: 'pop_source', sibling: 'edu_title', source: 'p2-edu_source' },
  // источник в продовольствии Экваториальной Гвинеи на слайде назван
  // food_source, как у блока ФАО, а на дашборде — своим именем
  {
    name: 'food_source',
    sibling: 'food_title_alt_equatorial_guinea',
    source: 'p2-food_source_alt_equatorial_guinea',
  },
];

// Кегль шаблона без подгонки под рамку: заголовок генерации всегда 6 pt
// (у Буркина-Фасо длинный заголовок ужимался мельче соседних подписей) —
// длинный переносится на вторую строку.
const FIXED_SIZE = new Set(['generation_title']);

// Фигуры, чей текст у страны — цельный комментарий (а не число под
// подписью шаблона): абзацы образца сверх текста страны снимаются.
const WHOLE_TEXT = new Set([
  'food_comment', 'water_comment', 'food_comment_brief', 'water_comment_brief',
]);

// Примечание туризма на слайде — как в шаблоне: заголовок «Примечание:»
// отдельной строкой (первый прогон шаблона, с переносом), за ним текст.
// У страны в примечании дашборда — «Прим: …» и второй абзац с источником;
// источник у блока слайда свой, поэтому берётся только первый абзац.
const tourismNote = (element, value) => {
  const first = (Array.isArray(value) ? value : [value])[0];
  const runs = Array.isArray(first) ? first : [first];
  const text = runs.map((run) => (run && typeof run === 'object' ? run.t || '' : String(run ?? ''))).join('').trim();
  const prefix = (((element.text.paragraphs || [])[0] || {}).runs || [])[0];
  // «Прим: », «Note: », «Note : » — подпись до двоеточия
  const body = text.replace(/^[^:\s][^:]{0,15}:\s*/, '');
  if (!prefix || body === text) return [[text]];
  return [[prefix.t, body]];
};

// Абзацы шаблона сверх текста страны помечаются false — снимаются.
const wholeText = (element, value) => {
  const own = (Array.isArray(value) ? value : [value]).filter((paragraph) => paragraph !== false);
  const extra = ((element.text || {}).paragraphs || []).length - own.length;
  return extra > 0 ? [...own, ...Array(extra).fill(false)] : own;
};

// имя без номера тёзки: food_info#2 → food_info
const baseOf = (name) => name.replace(/#\d+$/, '');
const groupOf = (element) => element.outerGroup || (element.groupPath || [])[0];

// тёзки на слайде текущего языка: базовое имя → фигуры
const TWINS = new WeakMap();
const twinsOf = (base) => {
  const sheet = slideSheet();
  if (!TWINS.has(sheet)) {
    const map = new Map();
    sheet.elements.forEach((element) => {
      const key = baseOf(nameOf(element.id));
      map.set(key, [...(map.get(key) || []), element]);
    });
    TWINS.set(sheet, map);
  }
  return TWINS.get(sheet).get(base) || [];
};

// Источник контента для фигуры слайда. Имя повторяется (food_info —
// подзаголовок «Добывающего сектора» и подпись блока еды; pop_source —
// источник у трёх блоков): контент дашборда получает тёзка из того же
// блока, что фигура дашборда, остальные остаются с текстом шаблона. Без
// этого подзаголовок добычи получал текст про калорийность.
const sourceFor = (id) => {
  const name = nameOf(id);
  const base = baseOf(name);
  if (name in MANUAL) return MANUAL[name];
  if (GENERIC.test(base)) return null;
  if (SHARED_TWINS.has(base)) return IDS.get(base) || null;
  const twins = twinsOf(base);
  const self = twins.find((element) => element.id === id);
  const renamed = self && RENAMED.find((rule) => rule.name === base
    && twinsOf(rule.sibling).some((other) => groupOf(other) && groupOf(other) === groupOf(self)));
  if (renamed) return renamed.source;
  const target = IDS.get(base);
  if (!target || twins.length < 2) return name === base ? target : null;
  const group = DASHBOARD_GROUPS.get(target);
  const owner = twins.find((element) => group && (element.groupPath || [])[0] === group);
  if (owner) return owner.id === id ? target : null;
  return name === base ? target : null;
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
  // по охвату начальным образованием: госрасходов нет и у Эритреи («—»),
  // а блок шаблона с прочерком лучше альтернативы с дашборда (решение
  // автора, 2026-10-20)
  { id: 'edu', key: 'school_enrollment_primary' },
  { id: 'pop', key: 'pop_chart' },
  { id: 'digit', key: 'ind_internet' },
  { id: 'energy', key: 'el_access' },
  { id: 'agro', key: 'agro_chart' },
  { id: 'top_com', key: 'top_com_chart' },
  // у стран с альтернативным туризмом (Либерия, Джибути…) бублика нет
  { id: 'tourism', key: 'inbound_arrivals_chart' },
  // у Ливии долга нет — блок стоит с «нет данных», как на дашборде
  { id: 'debt', key: 'debt_treemap' },
  // продовольствие Экваториальной Гвинеи — импорт по странам и товарам
  { id: 'food_alt_gnq', key: 'rem_chart_alt_equatorial_guinea' },
  { id: 'gdp', key: 'gdp_chart' },
  { id: 'health', key: 'h_spend_sh_gdp' },
  // у стран без моря портов нет
  { id: 'ports', key: 'port_1_card' },
  { id: 'import', key: 'import_chart' },
  { id: 'investors', key: 'investors_chart' },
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

// Половинный блок «Сельское хозяйство» (agro_half) — без ресурсов: на
// культуру одна полоса использования, как в широком блоке (решение автора,
// 2026-10-20). Названия культур стоят в плашках шаблона слева от графика,
// поэтому подписи категорий пустые: пять полос встают напротив плашек.
// Выгрузка меняет двухуровневые категории шаблона на одноуровневые
// (flatCategories, exportPptx.js).
const AGRO_USE = new Set(['Потребление и др.', 'Переработка', 'Экспорт']);
const AGRO_NAME_GAP = 6;   // от плашек названий до оси, px слайда
const AGRO_LEGEND_SIZE = 6.67;   // легенда — 5 pt (решение автора, 2026-10-20)

// Легенда половинного блока — пункт в одну строку («Потребление и др.» без
// переноса, решение автора 2026-10-20): рамка шаблона (68 px) уже самого
// длинного названия в 5 pt. Рамка — по названию плюс маркер и поля
// PowerPoint, правым краем у края диаграммы; область графика кончается
// перед ней, чтобы верхние полосы не заходили под легенду. Доли рамки
// диаграммы; общее для веба (slideChart) и выгрузки (agroHalfChart).
const AGRO_LEGEND_ROOM = 12;   // поля рамки легенды и зазор маркера, px
const AGRO_LEGEND_GAP = 0.01;  // от конца области графика до легенды
const agroLegend = (legend, names, width) => {
  if (!legend || !legend.box || !width) return null;
  const text = Math.max(0, ...names.map((name) => textWidth(String(name || '').trim(), AGRO_LEGEND_SIZE)));
  const need = (text + AGRO_LEGEND_SIZE * 1.6 + AGRO_LEGEND_ROOM) / width;
  const w = need <= legend.box.w ? legend.box.w : Math.min(need, 0.5);
  const x = Math.min(legend.box.x, 1 - w - 0.003);
  return { box: { ...legend.box, x, w } };
};

const agroHalfChart = (country, element, mapOff) => {
  const dash = ((country && country.charts) || {})['p1-agro_chart'];
  const template = element && element.chart;
  if (!dash || !dash.series || !template || !template.series) return null;
  // Без карты рамка графика — по колонке (как карточки портов): блок
  // шириной 358 px ужимался в колонке 303 px целиком, и легенда 5 pt
  // выходила 4,2 pt. Доли области построения и легенды ниже считаются
  // от новой ширины; легенда — от своего места в шаблоне, в пикселях.
  const group = (element.groupPath || [])[0];
  const blockLeft = Math.min(...slideSheet().elements
    .filter((other) => (other.groupPath || [])[0] === group).map((other) => other.box[0]));
  const oldWidth = element.box[2];
  const width = mapOff ? Math.min(oldWidth, blockLeft + EVEN_COLUMN_WIDTH - element.box[0]) : oldWidth;
  const frame = [element.box[0], element.box[1], width, element.box[3]];
  const pairs = Math.floor((dash.categories || []).length / 2);
  if (!pairs) return null;
  // ряды использования — по русским именам в данных, в переведённом
  // контенте — первые три (порядок рядов у импорта один); имя ряда —
  // шаблона на языке слайда, ряды шаблона идут в том же порядке
  const all = dash.series.map((series, index) => ({ series, index }));
  const named = all.filter(({ series }) => AGRO_USE.has(String(series.name || '').trim()));
  const use = named.length ? named : all.slice(0, AGRO_USE.size);
  if (!use.length) return null;
  const rows = use.map(({ series }) => Array.from({ length: pairs }, (_, pair) => {
    const value = series.values ? series.values[2 * pair + 1] : null;
    return value === undefined ? null : value;
  }));
  const top = Math.max(...rows[0].map((_, index) => rows
    .reduce((sum, row) => sum + (row[index] || 0), 0)));
  if (!(top > 0)) return null;
  const rough = top / AGRO_TICKS;
  const power = 10 ** Math.floor(Math.log10(rough));
  const valUnit = [1, 2, 5, 10].map((factor) => factor * power)
    .find((step) => step >= rough - 1e-12);
  const valMax = Math.ceil(top / valUnit - 1e-9) * valUnit;
  // подписи — из данных, по правилу широкого блока: снимается та, что не
  // влезает в свой отрезок (точечные правки шаблона расставлены под пары
  // и гасили бы подписи не тех культур)
  const plotWidth = ((template.plot || {}).w || 1) * oldWidth;
  const labelFont = (template.series.find((series) => series.labels && series.labels.font) || {}).labels;
  const labelSize = (labelFont && labelFont.font && labelFont.font.sz) || 6.49;
  const fitsIn = (value) => value > 0 && value * (plotWidth / valMax)
    >= GLYPH * labelSize * formatValue(value, 0).length + 8;
  // Область построения — сразу за плашками названий: в шаблоне между ними
  // стояли подписи «Ресурсы / Использование», без них там пустая полоса
  // (решение автора, 2026-10-20). Правый край — шаблонный.
  const names = slideSheet().elements.filter((other) => /^p1-(top_\d_production_name|agro_others)/.test(other.id)
    && (other.groupPath || [])[0] === (element.groupPath || [])[0]);
  // доли шаблона — в доли новой ширины рамки (пиксели те же)
  const rescale = (box) => (box && width !== oldWidth
    ? { ...box, x: (box.x * oldWidth) / width, w: (box.w * oldWidth) / width } : box);
  let plot = rescale(template.plot);
  if (names.length && plot) {
    const [x] = element.box;
    const left = (Math.max(...names.map((other) => other.box[0] + other.box[2])) + AGRO_NAME_GAP - x) / width;
    if (left < plot.x) plot = { ...plot, x: left, w: plot.w + plot.x - left };
  }
  const legend = agroLegend(template.legend && { ...template.legend, box: rescale(template.legend.box) },
    use.map(({ series, index }) => (template.series[index] || series).name), width);
  if (legend && plot && legend.box.x - AGRO_LEGEND_GAP < plot.x + plot.w) {
    plot = { ...plot, w: Math.max(0.1, legend.box.x - AGRO_LEGEND_GAP - plot.x) };
  }
  return {
    categories: Array(pairs).fill(''),
    flatCategories: true,
    plot,
    frame: width !== oldWidth ? frame : null,
    legendBox: legend && legend.box,
    valMax,
    valUnit,
    series: use.map(({ series, index }, at) => ({
      name: (template.series[index] || series).name,
      values: rows[at],
      labels: {
        points: Object.fromEntries(rows[at]
          .map((value, point) => [value, point])
          .filter(([value]) => value !== null && !fitsIn(value))
          .map(([, point]) => [String(point), { delete: true }])),
      },
    })),
  };
};

const horizontalCategories = (element, value) => {
  const template = element.chart || {};
  const plot = value.plot || template.plot;
  const categories = value.categories || template.categories;
  if (!plot || !categories || !categories.length) return { ...value, catNoRotate: true };
  const size = value.catSize || (((template.axis || {}).catFont || {}).sz) || 6.67;
  const room = (plot.w * element.box[2]) / categories.length - 4;
  const fits = (line) => textWidth(line, size) <= room;
  // подпись со строками автора («Африка» / «южнее Сахары») — как есть:
  // переносится только однострочная, не влезающая в столбец
  const wrap = (label) => {
    const line = String(label);
    if (line.includes('\n') || fits(line)) return line;
    const hyphen = line.indexOf('-');
    if (hyphen > 0 && hyphen < line.length - 1) return `${line.slice(0, hyphen + 1)}\n${line.slice(hyphen + 1)}`;
    const space = line.lastIndexOf(' ');
    return space > 0 ? `${line.slice(0, space)}\n${line.slice(space + 1)}` : line;
  };
  return { ...value, categories: categories.map(wrap), catNoRotate: true };
};

// Обрезка холста с пропорциями aspect под рамку box без искажения (доли
// холста, как srcRect PowerPoint); пропорции почти совпали — без обрезки.
const coverCrop = (aspect, box) => {
  const frame = box[2] / box[3];
  if (!aspect || !frame || Math.abs(aspect / frame - 1) < 0.005) return null;
  const side = aspect > frame ? (1 - frame / aspect) / 2 : (1 - aspect / frame) / 2;
  const round = (value) => Number(value.toFixed(5));
  return aspect > frame
    ? { l: round(side), r: round(side), t: 0, b: 0 }
    : { l: 0, r: 0, t: round(side), b: round(side) };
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

// Рамки карточек в шаблоне шире текста (у третьей — 390 px), и блок
// «Портов» шириной 402 px не влезал в место: ужимался целиком, заголовок
// и текст выходили мельче шаблонных 10 и 6 pt. Карточка поэтому не шире
// места от левого края блока: с картой — правой половины ряда (264,8 px,
// она уже левой), без карты — колонки (EVEN_COLUMN_WIDTH). Рамка третьей
// карточки в шаблоне ниже её текста и выводила блок за высоту ряда
// (185,6 px при 179,6) — блок ужимался на 3%; при раскладке блок
// считается по высоте ряда (maxHeight). Все карточки раскладываются по образцу port_2 (как данные: четыре
// абзаца) — у port_3 в шаблоне два пустых абзаца без оформления, и строки
// товарных групп Босасо выходили другим кеглем и шрифтом. Длинный текст
// переносится и при нужде ужимается под рамку (fitScale).
export const PORTS_WIDTH = 264.8;
export const PORTS_HEIGHT = 179.6;   // самый низкий ряд слайда
// Без карты — три колонки одной ширины с равными промежутками от левого
// края карты до правого края полос (slideRows.js, COLUMNS)
const EVEN_COLUMN_GAP = 24;
const EVEN_AREA_RIGHT = 992;
export const EVEN_COLUMN_WIDTH = (() => {
  const frame = (slideLayout.sheets[0].elements.find((element) => element.id === 'p1-map') || {}).box
    || [35, 98.1, 361.1, 510.6];
  return (EVEN_AREA_RIGHT - frame[0] - 2 * EVEN_COLUMN_GAP) / 3;
})();

const portCard = (element, value, mapOff) => {
  const name = nameOf(element.id);
  const pattern = slideElement('port_2_card');
  const paragraphs = stripSize(value);
  const layout = pattern
    ? { ...element, text: { ...element.text, paragraphs: pattern.text.paragraphs } }
    : element;
  const own = name === 'port_1_card' && pattern
    ? [element.box[0], element.box[1], pattern.box[2], element.box[3]]
    : element.box;
  const title = slideElement('ports_title');
  const block = title
    ? slideSheet().elements.filter((other) => other.outerGroup && other.outerGroup === title.outerGroup)
    : [];
  const left = block.length ? Math.min(...block.map((other) => other.box[0])) : own[0];
  const right = left + (mapOff ? EVEN_COLUMN_WIDTH : PORTS_WIDTH);
  // по высоте рамка карточки — шаблонная: обрезанная по ряду, третья
  // карточка с четырьмя строками ужималась до 4,8 pt; по высоте ряда блок
  // считается только при раскладке (maxHeight, slideRows.js)
  const box = [own[0], own[1], Math.min(own[2], right - own[0]), own[3]];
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
// под последним. Слот направления не заходит за линию своего ряда. Берутся
// из шаблона: горизонтальные линии во всю среднюю колонку (короткие —
// у правой колонки, внутри блоков — не в счёт). Геометрия у слайдов на всех
// языках одна, поэтому — по русскому макету.
const MIDDLE_LINES = (() => {
  const lines = slideLayout.sheets[0].elements
    .filter((element) => element.kind === 'line' && element.box[2] > 400 && element.box[3] < 1)
    .map((element) => element.box)
    .sort((a, b) => a[1] - b[1]);
  return lines.length === 4 ? lines : null;
})();
export const COLUMN_TOP = MIDDLE_LINES ? MIDDLE_LINES[0][1] : 98.3;
export const ROW_LINES = MIDDLE_LINES ? MIDDLE_LINES.slice(1).map((box) => box[1]) : [288.9, 479.6, 670.2];
// средняя колонка по горизонтали — по тем же линиям
export const COLUMN_X = MIDDLE_LINES
  ? [MIDDLE_LINES[0][0], MIDDLE_LINES[0][0] + MIDDLE_LINES[0][2]] : [410.2, 1004.9];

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
// Заголовки направлений в шаблоне набраны прописными («ДОСТУПНАЯ
// ЭНЕРГИЯ…») — так же пишется и выбранное направление.
const isUpper = (element) => {
  const text = plainText((((element || {}).text || {}).paragraphs || [])
    .map((paragraph) => paragraph.runs || []));
  return /[A-Za-zА-Яа-яЁё]/.test(text) && text === text.toLocaleUpperCase();
};

const directionDraft = (choice, titleElement, textElement) => {
  const item = { ...itemLabel(choice), direction: directionLabel(choice.direction) };
  const upper = isUpper(titleElement)
    ? item.direction.toLocaleUpperCase(slideLanguage().lang) : item.direction;
  // Короткое слово не висит в конце строки: в шаблоне «И ДОСТУП К ВОДЕ»
  // перенесено вместе с «И» — пробел после слова в одну-две буквы
  // неразрывный (и в вебе, и в PowerPoint).
  const direction = upper.replace(/(^|\s)(\S{1,2}) +/gu, '$1$2\u00a0');
  return {
    title: [[{ t: direction, ...runStyle(titleElement) }]],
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
// У половинного блока (top_com_chart_half) места свои, те же по именам:
// выравниваются так же, по его полосам.
const RANK_IDS = Array.from({ length: 10 }, (_, index) => `p1-top_com_${index + 1}_rank`);
const RANK_NAMES = RANK_IDS.map((id) => nameOf(id));
const alignRanks = (country, out) => {
  const halfRanks = RANK_NAMES.map((name) => slideSheet().elements.find((element) => (
    baseOf(nameOf(element.id)) === name && (element.groupPath || [])[0] === 'top_com_chart_half')));
  alignRankSet(country, out, RANK_IDS.map((id) => slideSheet().elements.find((element) => element.id === id)));
  alignRankSet(country, out, halfRanks);
  // места — в строку, как у широкого блока (в копии у половинного в
  // шаблоне включён перенос, и английское «32nd» ломалось на две строки);
  // текст прижат вправо и растёт влево
  out.noWrap = out.noWrap || [];
  halfRanks.filter(Boolean).forEach((element) => out.noWrap.push(element.id));
  // шрифт — Arial, как у мест широкого блока (в копии шаблона — Calibri;
  // решение автора, 2026-10-20)
  halfRanks.filter(Boolean).forEach((element) => {
    if (out.text[element.id] !== undefined) out.text[element.id] = withFont(out.text[element.id], 'Arial');
  });
};

// прогоны текста (строки или объекты) — с заданным шрифтом
const withFont = (value, font) => {
  const run = (item) => (item && typeof item === 'object' ? { ...item, font } : { t: item ?? '', font });
  const paragraph = (item) => (Array.isArray(item) ? item.map(run) : [run(item)]);
  return (Array.isArray(value) ? value : [value]).map(paragraph);
};
const alignRankSet = (country, out, ranks) => {
  const rows = ((((country && country.charts) || {})['p1-top_com_chart'] || {}).categories || []).length;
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

// Значения плиток длиннее образца («100%» вместо «52%», «106 %» вместо
// «33%»): рамки шаблона рассчитаны на образец, и длинное значение
// переносилось в PowerPoint («100 / %») или наезжало в вебе на место
// в Африке. Значение раздвигает свою строку: рамка — по тексту (без
// переноса, noWrap), соседи справа в той же строке (место, год, среднее)
// сдвигаются на прирост ширины текста. Значение — крупный кегль (от 12 px)
// и короткий образец; соседи — не дальше двух ширин рамки, дальше уже
// другая колонка блока (и не дальше 120 px).
const VALUE_MIN_SIZE = 12;
const VALUE_MAX_CHARS = 10;
// крупнее — уже заголовки (название страны), их соседи — чужие блоки
const VALUE_MAX_SIZE = 24;
const VALUE_REACH = 120;   // дальше соседа справа не ищем, px
const runsWidth = (runs, size) => runs.reduce((sum, run) => sum + measure(String(run.t || ''),
  `${run.b ? 'bold ' : ''}${run.sz || size}px ${run.font || 'Arial'}`), 0);

// Блок фигуры для pushValues: значение двигает только фигуры своего блока.
// На слайде — ряд средней колонки, за краем — внешняя группа образца:
// запаркованные блоки стоят там вплотную, и значение «Образования»
// сдвигало часть фигур «Туризма» (подпись «Всего…» уехала с кольца).
// Запасные плитки (digitTiles, energyTiles) встают на место чужой плитки:
// двигаются и выравниваются вместе с блоком, куда встали, и по своей
// новой рамке — иначе место «соцсетей» у Ливии не уезжало вместе с
// колонкой мест, сдвинутой длинным «199%» соседа.
const ALT_HOST = { metrics_23: 'digit', metrics_dpi: 'digit', metrics_el_alt: null };
const altGroupOf = (element) => {
  const group = element.outerGroup || (element.groupPath || [])[0];
  return Object.prototype.hasOwnProperty.call(ALT_HOST, group) ? group : null;
};

const pushBlock = (element, box = element.box) => {
  const [x, y, w, h] = box;
  const { w: slideW, h: slideH } = slideLanguage().slideLayout;
  if (x < slideW && y < slideH) {
    const middle = y + h / 2;
    const row = ROW_LINES.findIndex((line) => middle < line);
    return x + w / 2 >= COLUMN_X[0] && x + w / 2 <= COLUMN_X[1] ? `row${row}` : 'slide';
  }
  const alt = altGroupOf(element);
  if (alt && ALT_HOST[alt]) return ALT_HOST[alt];
  if (inDigitRegion({ box })) return 'digit';
  return element.outerGroup || (element.groupPath || [])[0] || element.id;
};

const pushValues = (out) => {
  const hidden = new Set(out.hidden);
  // скрытое (нет данных) ничего не двигает и не выравнивается
  // рамка для сдвигов — шаблонная; у вставшей на место запасной — новая
  const sourceElements = slideSheet().elements.filter((element) => !hidden.has(element.id));
  const elements = sourceElements.map((element) => (altGroupOf(element) && out.boxes[element.id]
    ? { ...element, box: out.boxes[element.id] }
    : element));
  const blockOf = new Map(elements.map((element) => [element.id, pushBlock(element)]));
  const sameBlock = (a, b) => blockOf.get(a.id) === blockOf.get(b.id);
  const boxOf = (element) => out.boxes[element.id] || element.box;
  out.noWrap = out.noWrap || [];

  // 1. Прирост ширины значений; рамка — по тексту, без переноса.
  const grow = new Map();
  elements.forEach((element) => {
    const value = out.text[element.id];
    if (value === undefined || !element.text || element.text.paragraphs.length !== 1) return;
    const sample = element.text.paragraphs[0].runs || [];
    const size = Math.max(0, ...sample.map((run) => run.sz || 0));
    const sampleText = sample.map((run) => run.t || '').join('');
    if (size < VALUE_MIN_SIZE || size > VALUE_MAX_SIZE || !sampleText.trim()
      || sampleText.length > VALUE_MAX_CHARS) return;
    const merged = applyContent(element, { text: { [element.id]: value } }).text.paragraphs;
    if (merged.length !== 1) return;
    const runs = merged[0].runs || [];
    const text = runs.map((run) => run.t || '').join('');
    if (!text.trim() || text.length > VALUE_MAX_CHARS) return;
    const [left = 0, , right = 0] = element.text.pad || [];
    const box = boxOf(element);
    const need = left + runsWidth(runs, size) + right + 1;
    if (need > box[2]) {
      out.boxes[element.id] = [box[0], box[1], need, box[3]];
      out.noWrap.push(element.id);
    }
    const delta = runsWidth(runs, size) - runsWidth(sample, size);
    if (delta > 0.5) grow.set(element.id, delta);
  });
  if (!grow.size) return;

  // Сдвиги считаются по рамкам шаблона, пока не перестанут меняться:
  // строка — фигура толкает соседей справа (на свой сдвиг плюс свой рост:
  // среднее по Африке, сдвинутое ростом значения, само может вырасти и
  // сдвинуть свою подпись дальше); колонка — фигуры с тем же левым краем в
  // соседних строках блока (места, годы, средние) встают на общий,
  // наибольший сдвиг, и колонки шаблона остаются ровными.
  const COLUMN_EDGE = 3;     // в шаблоне колонка подписей гуляет на 2–3 px
  const ROW_STEP = 100;
  const shift = new Map();
  const raise = (id, value) => {
    if ((shift.get(id) || 0) + 0.01 >= value) return false;
    shift.set(id, value);
    return true;
  };
  const sorted = [...elements].sort((a, b) => a.box[0] - b.box[0]);
  // строка: фигура толкает соседей справа
  const rowPass = () => {
    let moved = false;
    sorted.forEach((element) => {
      const push = (shift.get(element.id) || 0) + (grow.get(element.id) || 0);
      if (push <= 0) return;
      const [x, y, w, h] = element.box;
      sorted.forEach((other) => {
        if (other.id === element.id || !sameBlock(element, other)) return;
        const [ox, oy, , oh] = other.box;
        const middle = oy + oh / 2;
        if (middle < y || middle > y + h || ox <= x + w / 2
          || ox > x + w + Math.min(2 * w, VALUE_REACH)) return;
        if (raise(other.id, push)) moved = true;
      });
    });
    return moved;
  };
  // колонка: общий сдвиг у фигур с тем же левым краем
  const columnPass = () => {
    let moved = false;
    sorted.forEach((element) => {
      const own = shift.get(element.id) || 0;
      if (!own) return;
      const [x, y] = element.box;
      sorted.forEach((other) => {
        const [ox, oy] = other.box;
        if (other.id === element.id || !sameBlock(element, other) || Math.abs(ox - x) > COLUMN_EDGE
          || Math.abs(oy - y) > ROW_STEP) return;
        if (raise(other.id, own)) moved = true;
      });
    });
    return moved;
  };
  for (let pass = 0; pass < 20; pass += 1) {
    const byRows = rowPass();
    const byColumns = columnPass();
    if (!byRows && !byColumns) break;
  }

  shift.forEach((value, id) => {
    const element = elements.find((item) => item.id === id);
    const [x, y, w, h] = boxOf(element);
    out.boxes[id] = [x + value, y, w, h];
  });
};

// Плитки «Электроэнергии»: пустую плитку (её значение снято у страны на
// дашборде — пусто или ноль) заменяет запасная metrics_el_alt «Готовят на
// загрязняющем топливе», как на дашборде (BLOCK_ALT_ROWS в import_gdp.py):
// запасная одна, её берёт первая пустая по порядку дашборда, и только если
// у страны есть её значение. Плитка — внешняя группа слайда со значением
// (номера групп на слайде другие, чем на дашборде, поэтому — по значению);
// запасная встаёт по её левому верхнему углу, пустая снимается целиком
// вместе с подписью. Запасная без дела снимается.
const EL_TILES = ['el_access', 'el_firms', 'el_losses'];
const EL_ALT = { group: 'metrics_el_alt', value: 'poll_fuels_hh' };

const energyTiles = (out) => {
  const { elements } = slideSheet();
  const hidden = new Set(out.hidden);
  const outer = (element) => (element.groupPath || [])[0];
  const alt = elements.filter((element) => outer(element) === EL_ALT.group);
  if (!alt.length) return;
  const altValue = alt.find((element) => nameOf(element.id) === EL_ALT.value);
  const empty = EL_TILES.map((name) => elements.find((element) => nameOf(element.id) === name))
    .find((element) => element && hidden.has(element.id) && outer(element));
  if (!empty || !altValue || hidden.has(altValue.id)) {
    alt.forEach((element) => out.hidden.push(element.id));
    return;
  }
  const tile = elements.filter((element) => outer(element) === outer(empty));
  tile.forEach((element) => out.hidden.push(element.id));
  const origin = (list) => [Math.min(...list.map((element) => element.box[0])),
    Math.min(...list.map((element) => element.box[1]))];
  const [tx, ty] = origin(tile);
  const [ax, ay] = origin(alt);
  alt.forEach((element) => {
    const [x, y, w, h] = out.boxes[element.id] || element.box;
    out.boxes[element.id] = [x + tx - ax, y + ty - ay, w, h];
  });
};

// Блок «Цифровая экономика» в шаблоне лежит за краем слайда без своей
// группы (автор его разгруппировал, растягивая, 2026-10-20): его фигуры —
// всё, что в прямоугольнике от заголовка digital_title: карта кабелей,
// плитки в три колонки, источник, своя легенда. Запасные плитки
// (metrics_23, metrics_dpi) лежат над ним и в область не входят.
export const DIGIT_REGION = (() => {
  const title = slideLayout.sheets[0].elements.find((element) => element.id === 'p1-digital_title');
  if (!title) return null;
  const [x, y] = title.box;
  return [x - 15, y - 8, 700, 190];
})();
export const inDigitRegion = (element) => {
  if (!DIGIT_REGION) return false;
  const [x, y, w, h] = element.box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const [rx, ry, rw, rh] = DIGIT_REGION;
  return cx >= rx && cx <= rx + rw && cy >= ry && cy <= ry + rh;
};

// Плитки «Цифровой экономики»: показатель старше 2020 г. (у семи стран —
// цифровые платежи 2014–2017 гг.) заменяет запасная metrics_23 «Активные
// пользователи соц. сетей» (решение автора, 2026-10-19). Запасная одна —
// её берёт самая старая из устаревших плиток, и только если у
// страны есть её значение; без дела запасная снимается. На слайде плитки
// не сгруппированы: плитка — фигуры ячейки её значения (столбец — от
// значения до следующего столбца, строка — от подписи над значением до
// строки года под ним). Год запасной встаёт под её значением (фигура там
// в шаблоне названа made_rec_paym_year); прочие её фигуры, кроме подписи,
// значения и места, снимаются. Запасная встаёт по левому верхнему углу.
const DIGIT_TILES = ['ind_internet', 'made_rec_paym', 'price_mob_internet', 'ind_mob',
  'broad_mob_conn', 'median_speed_fixed_internet_ookla'];
const DIGIT_ALT = {
  group: 'metrics_23', value: 'social_users', rank: 'social_users_rank', year: 'social_users_year',
};
const DIGIT_OLDEST = 2020;
// значения третьей колонки: в замене устаревших не участвуют, но задают
// границу колонок
const DIGIT_EDGE_TILES = ['datacenters', 'mode_IPS_ru', 'status_id'];

// Плитка-группа с запасной: значение плитки пустое (у ЦОДов — 0) — на её
// место встаёт запасная группа, по левому верхнему углу; иначе запасная
// снимается (решение автора, 2026-10-20: 0 ЦОДов → «Платформа госуслуг»).
const GROUP_ALTS = [
  { tile: 'metrics_cod', value: 'datacenters', alt: 'metrics_dpi', empty: (text) => /^0+$/.test(text) },
];
const groupAlts = (out) => {
  const { elements } = slideSheet();
  const outer = (element) => (element.groupPath || [])[0];
  GROUP_ALTS.forEach((rule) => {
    const tile = elements.filter((element) => outer(element) === rule.tile);
    const alt = elements.filter((element) => outer(element) === rule.alt);
    if (!alt.length) return;
    const value = tile.find((element) => nameOf(element.id) === rule.value);
    const text = value ? textOfValue(out.text[value.id] !== undefined ? out.text[value.id] : value.text)
      .replace(/\s/g, '') : '';
    if (!tile.length || !value || !rule.empty(text)) {
      alt.forEach((element) => out.hidden.push(element.id));
      return;
    }
    tile.forEach((element) => out.hidden.push(element.id));
    const origin = (list) => [Math.min(...list.map((element) => element.box[0])),
      Math.min(...list.map((element) => element.box[1]))];
    const [tx, ty] = origin(tile);
    const [ax, ay] = origin(alt);
    alt.forEach((element) => {
      const [x, y, w, h] = out.boxes[element.id] || element.box;
      out.boxes[element.id] = [x + tx - ax, y + ty - ay, w, h];
    });
  });
};

// Страны, у которых подписи столбцов воды на слайде — 4 pt (см. slideContent).
const WATER_SMALL_LABELS = new Set(['GNQ']);

const textOfValue = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(textOfValue).join('');
  if (typeof value === 'object') {
    if (value.t !== undefined) return String(value.t);
    return Object.values(value).map(textOfValue).join('');
  }
  return '';
};

const digitTiles = (out) => {
  const { elements } = slideSheet();
  const outer = (element) => (element.groupPath || [])[0];
  const alt = elements.filter((element) => outer(element) === DIGIT_ALT.group);
  if (!alt.length) return;
  const hidden = new Set(out.hidden);
  const block = elements.filter((element) => inDigitRegion(element) && !hidden.has(element.id));
  const values = DIGIT_TILES
    .map((name) => block.find((element) => nameOf(element.id) === name))
    .filter(Boolean);
  // колонки плиток — и третья (ЦОДы, ИПС, цифровые ID): иначе плитка
  // второй колонки забирала бы в свою ячейку и соседнюю справа
  const columns = [...new Set([...values, ...DIGIT_EDGE_TILES
    .map((name) => block.find((element) => nameOf(element.id) === name))
    .filter(Boolean)]
    .map((element) => element.box[0]))].sort((a, b) => a - b);
  const textOf = (element) => textOfValue(out.text[element.id] !== undefined
    ? out.text[element.id] : element.text);
  const above = (list, value) => list
    .filter((element) => element !== value && Math.abs(element.box[0] - value.box[0]) < 2
      && element.box[1] < value.box[1])
    .sort((a, b) => b.box[1] - a.box[1])[0];
  const below = (list, value) => list
    .filter((element) => element !== value && Math.abs(element.box[0] - value.box[0]) < 2
      && element.box[1] > value.box[1])
    .sort((a, b) => a.box[1] - b.box[1])[0];
  const tileOf = (value) => {
    const label = above(block, value);
    const right = columns.find((x) => x > value.box[0] + 2) ?? Infinity;
    const top = (label ? label.box[1] : value.box[1]) - 2;
    return block.filter((element) => element.box[0] >= value.box[0] - 2
      && element.box[0] < right - 2 && element.box[1] >= top && element.box[1] < value.box[1] + 25);
  };
  const yearOf = (value) => {
    const slot = below(tileOf(value), value);
    const found = slot && textOf(slot).replace(/\s/g, '').match(/(19|20)\d{2}/);
    return found ? Number(found[0]) : null;
  };
  // устаревших бывает две (у Судана интернет 2017 г. и платежи 2014 г.):
  // запасная встаёт на место самой старой, при равных — первой по порядку
  const stale = values
    .map((value) => ({ value, year: yearOf(value) }))
    .filter(({ year }) => year !== null && year < DIGIT_OLDEST)
    .sort((a, b) => a.year - b.year)[0]?.value;
  const altValue = alt.find((element) => nameOf(element.id) === DIGIT_ALT.value);
  if (!stale || !altValue || hidden.has(altValue.id) || !textOf(altValue).trim()) {
    alt.forEach((element) => out.hidden.push(element.id));
    return;
  }

  const tile = tileOf(stale);
  tile.forEach((element) => out.hidden.push(element.id));
  const label = above(alt, altValue);
  const slot = below(alt, altValue);
  const rank = alt.find((element) => nameOf(element.id) === DIGIT_ALT.rank);
  const year = alt.find((element) => nameOf(element.id) === DIGIT_ALT.year);
  if (slot && year && slot !== year && out.text[year.id] !== undefined) {
    out.text[slot.id] = out.text[year.id];
  }
  const keep = new Set([altValue, label, slot, rank].filter(Boolean));
  alt.filter((element) => !keep.has(element)).forEach((element) => out.hidden.push(element.id));

  const origin = (list) => [Math.min(...list.map((element) => element.box[0])),
    Math.min(...list.map((element) => element.box[1]))];
  const [tx, ty] = origin(tile);
  const [ax, ay] = origin([...keep]);
  alt.forEach((element) => {
    const [x, y, w, h] = out.boxes[element.id] || element.box;
    out.boxes[element.id] = [x + tx - ax, y + ty - ay, w, h];
  });
  // место запасной — в колонке мест той плитки, которую она заменила: в
  // шаблоне запасная скопирована с плитки платежей, где справа от значения
  // стоит среднее по Африке, и в левой колонке (интернет у Южного Судана)
  // место стояло на 5 px правее мест соседей
  const beside = tile.filter((element) => element !== stale
    && Math.abs(element.box[1] - stale.box[1]) < 3 && element.box[0] > stale.box[0])
    .sort((a, b) => a.box[0] - b.box[0])[0];
  if (rank && beside) {
    const [, y, w, h] = out.boxes[rank.id];
    out.boxes[rank.id] = [beside.box[0], y, w, h];
  }
};

// Рубрика «Продовольствие и вода» над продовольствием Экваториальной
// Гвинеи: в ряду одна рубрика на оба блока (слева продовольствие, справа
// вода), а в группе альтернативы своей рубрики нет. Берётся рубрика блока
// ФАО (её экземпляр у еды за краем слайда) и ставится над заголовком
// альтернативы так же, как над заголовком «Основная культура…» (решение
// автора, 2026-10-20). Рамка общая для раскладки ряда (slideRows.js) и
// для отрисовки в вебе и выгрузке.
const BORROWED_RUBRICS = {
  food_alt_equatorial_guinea: {
    rubric: 'title_food_water', host: 'food', hostTitle: 'food_title',
    title: 'food_title_alt_equatorial_guinea',
  },
};

export const borrowedRubric = (group) => {
  const rule = BORROWED_RUBRICS[group];
  if (!rule) return null;
  const { elements } = slideSheet();
  const inGroup = (element, name) => (element.groupPath || [])[0] === name;
  const hostTitle = elements.find((element) => baseOf(nameOf(element.id)) === rule.hostTitle
    && inGroup(element, rule.host));
  const title = elements.find((element) => baseOf(nameOf(element.id)) === rule.title
    && inGroup(element, group));
  if (!hostTitle || !title) return null;
  const distance = (element) => Math.hypot(element.box[0] - hostTitle.box[0],
    element.box[1] - hostTitle.box[1]);
  const rubric = elements.filter((element) => baseOf(nameOf(element.id)) === rule.rubric)
    .sort((a, b) => distance(a) - distance(b))[0];
  if (!rubric) return null;
  const [rx, ry, rw, rh] = rubric.box;
  return {
    id: rubric.id,
    box: [title.box[0] + rx - hostTitle.box[0], title.box[1] + ry - hostTitle.box[1], rw, rh],
  };
};

// Treemap «Финансов» шире шаблонного у стран, где полоса двусторонних
// кредитов узкая и названия стран в неё не влезали (решение автора,
// 2026-10-20: Малави — «Китай», «Индия»). grow — на сколько шире (px
// слайда), легенда и примечание сдвигаются вправо на столько же; note —
// на сколько уже примечание, чтобы блок остался в своей половине ряда
// без ужатия. Рамки — общие для веба и выгрузки.
const DEBT_WIDER = { MWI: { grow: 36, note: 16 } };

const widerDebt = (country, out) => {
  const rule = country && DEBT_WIDER[country.code];
  if (!rule) return;
  const byName = (name) => slideSheet().elements.find((element) => nameOf(element.id) === name);
  const move = (name, dx, dw = 0) => {
    const element = byName(name);
    if (!element) return;
    const [x, y, w, h] = out.boxes[element.id] || element.box;
    out.boxes[element.id] = [x + dx, y, w + dw, h];
  };
  move('debt_treemap', 0, rule.grow);
  ['debt_legend_rect', 'debt_rect'].forEach((name) => move(name, rule.grow));
  move('debt_note', rule.grow, -(rule.note || 0));
};

// Раскладка оставшихся пунктов легенды карты — как на дашборде
// (legend_boxes в import_gdp.py): сетка шаблона из трёх столбцов по два
// пункта, пункты по порядку шаблона (по столбцам) встают в ячейки: шесть —
// как в шаблоне; пять — все, кроме правой нижней; четыре — два первых
// столбца; три — первая строка. Пункт переезжает целиком.
const LEGEND_ITEMS = ['infra_legend_rails_exist', 'infra_legend_rails_prop',
  'infra_legend_capital', 'infra_legend_auto', 'infra_legend_avia', 'infra_legend_ports'];
const LEGEND_SLOTS = {
  6: [0, 1, 2, 3, 4, 5], 5: [0, 1, 2, 3, 4], 4: [0, 1, 2, 3], 3: [0, 2, 4], 2: [0, 2], 1: [0],
};

const legendBoxes = (hidden) => {
  // пункт — фигуры его внешней группы (у «проектов ж/д» она названа
  // infra_legend_rails_prop_icon); легенда в блоке цифровой экономики —
  // во внешней группе digit и сюда не попадает
  const members = LEGEND_ITEMS.map((item) => slideSheet().elements.filter((element) => {
    const outer = (element.groupPath || [])[0];
    return onSlide(element) && outer && (outer === item || outer.startsWith(`${item}_`));
  }));
  if (members.some((list) => !list.length)) return {};
  const origins = members.map((list) => [
    Math.min(...list.map((element) => element.box[0])),
    Math.min(...list.map((element) => element.box[1])),
  ]);
  const shown = LEGEND_ITEMS.map((_, index) => index)
    .filter((index) => !members[index].some((element) => hidden.has(element.id)));
  const slots = LEGEND_SLOTS[shown.length] || [];
  const boxes = {};
  shown.forEach((index, at) => {
    const slot = origins[slots[at]];
    const dx = slot[0] - origins[index][0];
    const dy = slot[1] - origins[index][1];
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    members[index].forEach((element) => {
      const [x, y, w, h] = element.box;
      boxes[element.id] = [x + dx, y + dy, w, h];
    });
  });
  return boxes;
};

// Карта инфраструктуры с легендой и источником — левая колонка слайда.
// В режиме «графики вместо карты» (slideRows.js, leftPlaces) она снимается
// целиком — одним набором фигур в вебе и в выгрузке. Пункты легенды — по
// внешней группе: у «Цифровой экономики» своя легенда во внешней группе
// digit, её не трогаем.
export const mapIds = () => slideSheet().elements
  .filter((element) => element.id === 'p1-map' || element.id === 'p1-map_source'
    || (onSlide(element) && ((element.groupPath || [])[0] || '').startsWith('infra_legend_')))
  .map((element) => element.id);

// фигура на самом слайде, а не в запаркованных за краем блоках
function onSlide(element) {
  const { w, h } = slideLanguage().slideLayout;
  return element.box[0] < w && element.box[1] < h;
}

// Год под значением плитки «Цифровой экономики»: значение страны бывает
// в две строки («Межсекторная и для мобильных денег»), а год в шаблоне
// стоит под одной строкой и ложился на вторую. Год опускается под
// фактическую высоту значения (веб и выгрузка — одна рамка).
const DIGIT_YEARS = [['mode_IPS_ru', 'mode_IPS_ru_year'], ['status_id', 'status_id_year']];
const digitYears = (out) => {
  DIGIT_YEARS.forEach(([valueName, yearName]) => {
    const value = slideElement(valueName);
    const year = slideElement(yearName);
    if (!value || !year || !value.text || out.hidden.includes(value.id)) return;
    const content = out.text[value.id];
    if (!content) return;
    const paragraphs = applyContent(value, { text: { [value.id]: content } }).text.paragraphs;
    const [, vy, vw] = out.boxes[value.id] || value.box;
    const [left = 0, top = 0, right = 0] = value.text.pad || [];
    const height = top + paragraphsHeight(paragraphs, vw - left - right);
    const [yx, yy, yw, yh] = out.boxes[year.id] || year.box;
    const yearTop = ((year.text && year.text.pad) || [])[1] || 0;
    const need = vy + height - yearTop;
    if (need > yy + 0.5) out.boxes[year.id] = [yx, need, yw, yh];
  });
};

// Легенды на слайде — не мельче 5 pt с учётом ужатия блока (решение
// автора, 2026-10-20). Исключение — Буркина-Фасо и Экваториальная Гвинея:
// если в легенде есть длинное название страны, все легенды слайда — 4 pt.
// names — подписи легенд стоящих на слайде диаграмм (ряды, у круговых —
// категории). Ответ — кегль в px слайда и «ровно» (exact) или «не мельче».
export const LEGEND_MIN = 6.67;
const LEGEND_SMALL_SIZE = 5.33;
const LEGEND_SMALL = {
  BFA: ['буркина-фасо', 'burkina faso'],
  GNQ: ['экваториальная гвинея', 'equatorial guinea', 'guinée équatoriale'],
};
export const legendFloor = (code, names) => {
  const own = LEGEND_SMALL[code];
  const flat = (text) => String(text || '').replace(/[\s ]+/g, ' ').toLowerCase();
  if (own && (names || []).some((name) => own.some((word) => flat(name).includes(word)))) {
    return { size: LEGEND_SMALL_SIZE, exact: true };
  }
  return { size: LEGEND_MIN, exact: false };
};
// Ширина пункта боковой легенды в px: самая длинная строка подписи плюс
// значок и поля PowerPoint (у линии значок — около 22 pt при любом кегле).
// По ней рамка боковой легенды: пункты в столбик, как в шаблоне, — в
// широкой рамке PowerPoint ставил короткие пункты в строку (генерация
// у Зимбабве), — и без разрыва слов (веб — withLegendFloor, выгрузка —
// floorLegends).
export const sideLegendWidth = (names, size, line) => {
  const longest = Math.max(0, ...(names || []).flatMap((name) => String(name || '').split(/\n/))
    .map((part) => textWidth(part.trim(), size)));
  // PowerPoint шире канвы на несколько процентов и с полями у пункта:
  // без запаса «Соевое масло» и «Другие страны» переносились
  return longest * 1.08 + (line ? LINE_KEY_PX : size * 0.75 + 4) + LINE_LEGEND_ROOM + 12;
};

// подписи диаграммы, где ищется название страны: ряды и категории (у
// Экв. Гвинеи название стоит в подписях столбцов графика воды)
export const legendNames = (chart) => {
  if (!chart) return [];
  return [
    ...(chart.categories || []).map(String),
    ...(chart.series || []).map((series) => String(series.name || '')),
  ];
};

// Блоки шире колонки без карты («Добывающий сектор» на половину — 363 px,
// «Население» — 341 px при колонке 303 px) не ужимаются целиком — иначе
// мельче шаблона выходили и источник (4 pt вместо 5), и заголовок, и
// легенда (решение автора, 2026-10-20). Уже становится сам график: поле
// подписей категорий — в пикселях шаблона, область построения короче на
// лишнее, легенда и фигуры правее области (места в мире) — левее на столько
// же. Доли — от новой ширины рамки (веб — applyChart, выгрузка — plotLayout).
const NARROW_CHARTS = [
  { group: 'top_com_chart_half', chart: 'top_com_chart#2' },
  { group: 'pop', chart: 'pop_chart' },
];
const narrowCharts = (out) => {
  const { elements } = slideSheet();
  NARROW_CHARTS.forEach(({ group, chart: chartName }) => {
    const members = elements.filter((element) => (element.groupPath || [])[0] === group);
    const chart = members.find((element) => nameOf(element.id) === chartName);
    const value = chart && out.charts[chart.id];
    if (!chart || !chart.chart || !value || out.hidden.includes(chart.id)) return;
    const left = Math.min(...members.map((element) => element.box[0]));
    const right = Math.max(...members.map((element) => element.box[0] + element.box[2]));
    const delta = right - left - EVEN_COLUMN_WIDTH;
    if (delta <= 0.5) return;
    const [x, y, width, height] = out.boxes[chart.id] || chart.box;
    const narrow = width - delta;
    const plot = value.plot || chart.chart.plot;
    const legend = value.legendBox || (chart.chart.legend && chart.chart.legend.box);
    const next = { ...value };
    if (plot) {
      next.plot = {
        ...plot,
        x: (plot.x * width) / narrow,
        w: Math.max(0.1, (plot.w * width - delta) / narrow),
      };
      next.plotLayout = true;
    }
    if (legend) {
      next.legendBox = { ...legend, x: (legend.x * width - delta) / narrow, w: (legend.w * width) / narrow };
    }
    out.charts[chart.id] = next;
    out.boxes[chart.id] = [x, y, narrow, height];
    // правее поля подписей — места в мире и их шапка: левее на столько же
    const labels = x + (plot ? plot.x * width : 0);
    members.forEach((element) => {
      if (element === chart || element.box[0] < labels + 1) return;
      const [ex, ey, ew, eh] = out.boxes[element.id] || element.box;
      out.boxes[element.id] = [ex - delta, ey, ew, eh];
    });
  });
};

// Боковая легенда линий (темпы роста ВВП): у PowerPoint значок линии —
// около 22 pt при любом кегле, и в рамке шаблона на текст оставалось меньше
// самого длинного слова: «Зимбабве,» рвалось («Зимбабве / ,»), пункты
// налезали друг на друга. Если слово не влезает (в 5 pt), рамка легенды
// сдвигается влево, область построения кончается перед ней (веб и выгрузка).
const LINE_KEY_PX = 29;
const LINE_LEGEND_ROOM = 8;
const fitLineLegends = (out) => {
  slideSheet().elements.forEach((element) => {
    const template = element.chart;
    const value = out.charts[element.id];
    if (!template || !value || template.kind !== 'line' || !template.legend
      || template.legend.pos !== 'r' || !template.legend.box || out.hidden.includes(element.id)) return;
    const width = (out.boxes[element.id] || element.box)[2];
    const legend = value.legendBox || template.legend.box;
    const plot = value.plot || template.plot;
    const words = (value.series || template.series || [])
      .flatMap((series) => String(series.name || '').split(/\s+/)).filter(Boolean);
    const longest = Math.max(0, ...words.map((word) => textWidth(word, LEGEND_MIN)));
    const need = (longest + LINE_KEY_PX + LINE_LEGEND_ROOM) / width;
    const room = 1 - legend.x - 0.003;
    if (need <= room) return;
    const x = Math.max(plot ? plot.x + 0.25 : 0.4, 1 - 0.003 - need);
    const next = { ...value, legendBox: { ...legend, x, w: 1 - 0.003 - x } };
    if (plot && plot.x + plot.w > x - 0.01) {
      next.plot = { ...plot, w: Math.max(0.1, x - 0.01 - plot.x) };
      next.plotLayout = true;
    }
    out.charts[element.id] = next;
  });
};

// Плитки «Здравоохранения»: показатель старше 2019 г. снимается вместе
// со своей плиткой (решение автора, 2026-10-20; у Эритреи доступ
// к санитарии — 2016 г.). Плитка — фигуры её ячейки: колонка — по
// разделительной линии панели, строка — от подписи над значением до
// подписи следующего показателя в колонке (у нижних — до источника).
const HEALTH_TILES = [
  ['h_spend_sh_gdp', 'h_spend_year'], ['basic_sanit', 'basic_sanit_year'],
  ['inf_mort', 'inf_mort_year'], ['fert_rate', 'fert_rate_year'],
  ['out_pocket_exp', 'out_pocket_exp_year'], ['beds_per_10000', 'beds_per_10000_year'],
];
const HEALTH_OLDEST = 2019;
const healthTiles = (out) => {
  const group = slideSheet().elements.filter((element) => (element.groupPath || [])[0] === 'health');
  if (!group.length) return;
  const area = (element) => element.box[2] * element.box[3];
  const panel = group.filter((element) => element.kind === 'shape')
    .reduce((best, element) => (!best || area(element) > area(best) ? element : best), null);
  const divider = group.find((element) => element.kind === 'line' && element.box[2] < 1 && element.box[3] > 40);
  const title = group.find((element) => nameOf(element.id) === 'health_title');
  const texts = group.filter((element) => element.kind === 'text' && element !== title);
  const source = texts.reduce((low, element) => (!low || element.box[1] > low.box[1] ? element : low), null);
  const cells = group.filter((element) => element !== panel && element !== divider
    && element !== title && element !== source);
  const split = divider ? divider.box[0] : null;
  const side = (element) => (split === null ? 0 : (element.box[0] + element.box[2] / 2 < split ? 0 : 1));
  const tiles = HEALTH_TILES.map(([valueName, yearName]) => {
    const value = group.find((element) => nameOf(element.id) === valueName);
    const year = group.find((element) => nameOf(element.id) === yearName);
    if (!value) return null;
    // подпись над значением — ближайший текст выше него в той же колонке
    const label = cells.filter((element) => element.kind === 'text' && side(element) === side(value)
      && element.box[1] < value.box[1] - 4 && element.box[1] > value.box[1] - 32)
      .reduce((top, element) => (!top || element.box[1] < top.box[1] ? element : top), null);
    return { value, year, top: label ? label.box[1] : value.box[1] - 20 };
  }).filter(Boolean);
  tiles.forEach((tile) => {
    if (!tile.year) return;
    const match = plainText(out.text[tile.year.id] || '').match(/(19|20)\d{2}/);
    if (!match || Number(match[0]) >= HEALTH_OLDEST) return;
    const below = tiles.filter((other) => side(other.value) === side(tile.value) && other.top > tile.top);
    const bottom = below.length ? Math.min(...below.map((other) => other.top))
      : (source ? source.box[1] : Infinity);
    cells.forEach((element) => {
      const cy = element.box[1] + element.box[3] / 2;
      if (side(element) === side(tile.value) && cy >= tile.top - 1 && cy < bottom) out.hidden.push(element.id);
    });
  });
};

// Колонка объёмов импорта — строками напротив полос (как на дашборде,
// Sheet.jsx alignTradeTotals): рамка — по высоте области построения
// графика слайда. В выгрузке рамка идёт отсюда, как у прочих фигур (с
// пересчётом в координаты группы), а шаг строки — по ней (exportPptx.js).
const tradeTotals = (out) => {
  const { elements } = slideSheet();
  TRADE_TOTALS.forEach(({ chart: chartId, totals: totalsId }) => {
    const chart = elements.find((element) => element.id === chartId);
    const totals = elements.find((element) => element.id === totalsId);
    const plot = chart && chart.chart && chart.chart.plot;
    if (!plot || !totals || out.hidden.includes(totalsId)) return;
    const [, chartY, , chartH] = out.boxes[chartId] || chart.box;
    const [x, , w] = out.boxes[totalsId] || totals.box;
    out.boxes[totalsId] = [x, chartY + (plot.y || 0) * chartH, w, (plot.h || 1) * chartH];
  });
};

// Логотип внизу слайда (logo_footer_ru, logo_footer_eng, logo_footer_fr)
// снят на всех языках (решение автора, 2026-10-20) — в вебе и в выгрузке.
const footerLogo = (out) => {
  slideSheet().elements
    .filter((element) => nameOf(element.id).startsWith('logo_footer'))
    .forEach((element) => out.hidden.push(element.id));
};

// Линии рядов средней колонки (те же, по которым MIDDLE_LINES) и рамка
// карты: при графиках вместо карты линии продлеваются влево до её края.
const rowLineIds = () => slideSheet().elements
  .filter((element) => element.kind === 'line' && element.box[2] > 400 && element.box[3] < 1)
  .map((element) => element.id);
const mapFrame = () => (slideSheet().elements.find((element) => element.id === 'p1-map') || {}).box;

// options.mapOff — на месте карты графики (выбор страны, slideChoice.readMap)
export const slideContent = (country, directions, options = {}) => {
  const out = {
    text: {}, charts: {}, images: {}, tables: {}, boxes: {}, hidden: [], noWrap: [],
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
        const card = portCard(element, value, options.mapOff);
        out.text[element.id] = card.text;
        if (card.box !== element.box) out.boxes[element.id] = card.box;
        return;
      }
      if (part === 'charts' && name === 'agro_chart') value = agro;
      // половинный блок (тёзка agro_chart#2) — без ресурсов, agroHalfChart
      if (part === 'charts' && name === 'agro_chart#2') {
        value = agroHalfChart(country, element, options.mapOff);
        if (value && value.frame) out.boxes[element.id] = value.frame;
      }
      // подписи столбцов воды мельче шаблонных 5 pt — 4 pt (решение автора,
      // 2026-10-20): у Экваториальной Гвинеи «Экваториальная» не влезала в
      // столбец, и PowerPoint клал подписи наискось с многоточием
      if (part === 'charts' && name === 'water_chart' && value
        && WATER_SMALL_LABELS.has(country.code)) {
        value = { ...value, catSize: 5.33 };
      }
      // Подписи столбцов еды и воды — горизонтально (решение автора,
      // 2026-10-21): длинная подпись («Буркина-Фасо») не влезала в ширину
      // столбца, и PowerPoint клал подписи наискось, а веб склеивал соседние.
      // Не влезает — переносится после дефиса или по пробелу, в выгрузке
      // поворот запрещён (catNoRotate). Проценты над столбцами воды — без
      // ручных сдвигов шаблона, ровно над вершинами (labelsOutEnd).
      if (part === 'charts' && (name === 'food_chart' || name === 'water_chart') && value) {
        value = horizontalCategories(element, value);
        if (name === 'water_chart') value = { ...value, labelsOutEnd: true };
      }
      // Шкала графика из дашборда — по правилу дашборда: в шаблоне слайда
      // граница оси прибита под страну-образец (население — до 25 млн), а в
      // дашборде ось автоматическая. Иначе у Эритреи (6 млн) столбцы лежали
      // на дне шкалы до 24. Правило то же в выгрузке (exportPptx.js).
      if (part === 'charts' && value && value.valMax === undefined
        && element.chart?.axis?.valMax !== undefined
        && (DASHBOARD_CHARTS.get(source)?.axis?.valMax === undefined || AUTO_AXIS.has(name))) {
        value = { ...value, valAuto: true };
      }
      // Карта на слайде заполняет рамку шаблона целиком: легенда стоит
      // вплотную к её низу, и вписанная по пропорциям карта оставила бы
      // пустую полосу. Растягивать нельзя — рамка уже и выше холста карты
      // (0,71 против 0,84), карта вытянулась бы на 18%. Поэтому холст
      // обрезается поровну по бокам (у более широкой рамки — сверху и
      // снизу), как «Заливка» в PowerPoint; обрезку берёт и выгрузка.
      // Карта цифровой экономики — целиком, вписанная по своим пропорциям
      // (как на дашборде): обрезка образца в шаблоне подогнана под Гвинею
      // и растягивала бы чужую карту.
      if (part === 'images' && nameOf(element.id) === 'digit_map') {
        value = { ...value, crop: null };
      }
      if (part === 'images' && nameOf(element.id) === 'map') {
        value = { ...value, aspect: null, crop: coverCrop(value && value.aspect, element.box) };
      }
      // Кегль — слайда: явный кегль в контенте подогнан под рамку дашборда
      // (у комментариев 12 px) и перебивал бы оформление шаблона слайда.
      // Текст страны длиннее образца — ужимаем кегль под рамку слайда.
      if (part === 'text' && name === 'country') value = countryRuns(value);
      // Текст о темпах роста на слайде — без прогноза АфБР (forecast_abr):
      // в шаблоне слайда два абзаца, третий у страны — прогноз (решение
      // автора, 2026-10-20); на дашборде он остаётся
      if (part === 'text' && name === 'gdp_note' && Array.isArray(value)) {
        value = value.slice(0, 2);
      }
      // Комментарий страны заменяет текст фигуры целиком: образец в шаблоне
      // бывает в несколько абзацев (у еды — три), и лишние абзацы образца
      // встали бы под текстом любой страны.
      if (part === 'text' && baseOf(name) === 'tourism_note' && element.text) {
        value = tourismNote(element, value);
      }
      const whole = part === 'text' && WHOLE_TEXT.has(baseOf(name));
      if (whole) value = wholeText(element, value);
      const total = name === 'food_africa_total' || name === 'food_country_total';
      const fixed = total || FIXED_SIZE.has(baseOf(name));
      let ready = value;
      if (part === 'text') ready = fixed ? withoutSizes(value) : fitText(element, withoutSizes(value));
      // ужатый кегль приходит готовыми абзацами — пометки снова дописываются
      out[part][element.id] = whole ? wholeText(element, ready) : ready;
    });
    if ((country.hidden || []).includes(source)) out.hidden.push(element.id);
  });
  energyTiles(out);
  digitTiles(out);
  groupAlts(out);
  widerDebt(country, out);
  // без данных ФАО у страны с альтернативой продовольствия рубрика блока
  // ФАО встаёт над альтернативой (borrowedRubric)
  if (!hasData(country, 'food_chart') && hasData(country, 'rem_chart_alt_equatorial_guinea')) {
    const borrowed = borrowedRubric('food_alt_equatorial_guinea');
    if (borrowed) out.boxes[borrowed.id] = borrowed.box;
  }

  // Легенда карты: пункты, снятые у страны на дашборде (порты у страны без
  // моря, ж/д у островной — legend_hidden в import_gdp.py), снимаются и на
  // слайде — по именам групп пункта: значки в них безымянные.
  const hidden = new Set(country.hidden || []);
  const legendGroups = new Set(sheetLayout.sheets
    .flatMap((sheet) => sheet.elements || [])
    .filter((element) => hidden.has(element.id))
    .flatMap((element) => element.groupPath || [])
    .filter((group) => group.startsWith('infra_legend_')));
  if (legendGroups.size) {
    slideSheet().elements
      .filter((element) => onSlide(element)
        && (element.groupPath || []).some((group) => legendGroups.has(group)))
      .forEach((element) => out.hidden.push(element.id));
  }
  Object.assign(out.boxes, legendBoxes(new Set(out.hidden)));

  alignRanks(country, out);
  pushValues(out);
  tradeTotals(out);
  digitYears(out);
  healthTiles(out);
  if (options.mapOff) narrowCharts(out);
  fitLineLegends(out);
  if (options.mapOff) {
    out.hidden.push(...mapIds());
    // линии рядов — и под местами слева: от левого края колонки карты
    rowLineIds().forEach((id) => {
      const element = slideSheet().elements.find((item) => item.id === id);
      const [x, y, w, h] = out.boxes[id] || element.box;
      const left = (mapFrame() || [x])[0];
      out.boxes[id] = [left, y, x + w - left, h];
    });
  }
  // источник одной строкой под «Автодорогами» (map_source#2) — только без
  // карты: с картой источник стоит под ней (map_source)
  if (!options.mapOff) {
    slideSheet().elements
      .filter((element) => element.id.startsWith('p1-map_source#'))
      .forEach((element) => out.hidden.push(element.id));
  }
  footerLogo(out);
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
  // treemap долга — подписями шаблона слайда: название и доля в две строки,
  // 5 pt, внизу ячейки слева (то же в выгрузке: кегль шаблона)
  if (name === 'debt_treemap') {
    // поле вокруг мозаики — как у PowerPoint на слайде (5,75 pt = 7,67 px,
    // замерено по рендеру): с дашбордными 9,5 px полоса двусторонних у
    // Малави выходила на 2 px уже, и «Индия» не влезала
    chart = {
      ...chart,
      cellLabels: {
        fontSize: 6.67, padLeft: 4.5, padBottom: 6, step: 10, inset: 7.67,
      },
    };
  }
  // подписи долей 3% и меньше не рисуются (то же в выгрузке)
  if (name === 'generation_chart') {
    chart = { ...chart, labelMaxHidden: GENERATION_HIDDEN_PERCENT };
  }
  if (AXIS_TICKS[name]) chart = { ...chart, ...AXIS_TICKS[name] };

  // легенда круговой — колонками по три, как PowerPoint в шаблоне слайда
  // (slidePieLegend; та же раскладка в выгрузке, exportPptx.js)
  // Высокая рамка — одной колонкой в кегле шаблона, длинное название
  // переносится по ширине рамки (wrap), как у PowerPoint
  if ((chart.kind === 'doughnut' || chart.kind === 'pie') && chart.legend && chart.legend.box) {
    const grid = slidePieNeedsGrid((chart.categories || []).length,
      chart.legend.box.h * element.box[3], (chart.legend.font || {}).sz);
    chart = { ...chart, legend: { ...chart.legend, ...(grid ? { grid: true } : { wrap: true }) } };
  }
  // легенда над полосами — раскладкой PowerPoint, без ужатия кегля
  // легенда слайда: пункты боковой легенды делят рамку по высоте, как у
  // PowerPoint (SheetChart.jsx, legend.slide)
  if (chart.legend && chart.legend.box && !chart.legend.slide) {
    chart = { ...chart, legend: { ...chart.legend, slide: true } };
  }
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
