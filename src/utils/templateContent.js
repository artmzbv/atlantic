import countryList from '../data/countries/list.json';
import countryFlags from '../data/countryFlags.json';
import { datacenterRankPositions, digitalMetricStyle, digitalMetricValue, isDigitalBenchmark } from './digitalMetricStyle';
import { externalDebtText, hasExternalDebtRecord } from './externalDebt';
import { agroDisplayLabel, agroTextStyle } from './agroTextStyle';
import { resourceSource } from './resourceSource';
import { foodTotalPositions } from './foodTotalPositions';
import { withTemplateAnnotations } from './templateAnnotations';
import { nativeEthnicity, authoredLanguages, authoredEthnicitySource } from './nativeEthnicity';
import { populationChartStyle } from './populationChartStyle';
import { template3ChartStyle } from './template3ChartStyles';
import { nativeChartReadability } from './nativeChartReadability';
import { template3Text, template3TourismText } from './template3Content';
import { arialTextWidth, fitTemplateText, fitFilledTemplateNode, measureTemplateTextWidth } from './templateTextFit';
import { populationTrendTitle } from './populationTitle';
import { applyContent } from './content';
import { WORLD_MAP_ID } from './worldMap';
import { growthPointLabels } from './growthPointLabels';
import { niceScale, rankColumnRight, RESOURCE_BAR_LABEL_FORMAT, RUSSIA_TRADE_SMALL_LABEL_FORMAT, textWidth } from './sheetChart';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const own = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
const scalar = (value) => {
  if (value === null || value === undefined || value === false) return '';
  if (Array.isArray(value)) return value.map(scalar).join('');
  if (typeof value === 'object') return value.runs ? scalar(value.runs) : String(value.t ?? '');
  return String(value);
};
const linesOf = (value) => (Array.isArray(value) ? value : [value]).map(scalar);
const textOf = (element) => (element.text?.paragraphs || []).map((paragraph) => scalar(paragraph.runs || [])).join('\n');
const paragraphs = (value) => [[String(value ?? '')]];
const inlineRuns = (value) => {
  const runs = [];
  (Array.isArray(value) ? value : [value]).filter(Boolean).forEach((paragraph) => {
    const parts = paragraph?.runs || (Array.isArray(paragraph) ? paragraph : [paragraph]);
    if (runs.length) runs.push(' ');
    parts.forEach((run) => runs.push(run && typeof run === 'object' ? { ...run } : String(run ?? '')));
  });
  return runs;
};
const withoutSizing = (value) => {
  if (Array.isArray(value)) return value.map(withoutSizing);
  if (!value || typeof value !== 'object') return value;
  const result = { ...value };
  delete result.sz;
  if (result.runs) result.runs = withoutSizing(result.runs);
  return result;
};
const elementsOf = (layout) => (layout.sheets || []).flatMap((sheet) => (sheet.elements || [])
  .map((element) => ({ element, page: element.targetPage || sheet.index })));
const placeholder = (value) => /^\s*S\s*$/.test(value)
  || /тумба[ -]?юмба|текст-рыба|lorem ipsum|здесь\s+буд(?:ет|ут)|^[\sХXхx.]+$/iu.test(value);
const staticName = (name) => /(?:_title|_caption|_title_rect|_rect|_line|_panel|_background|_section)$/.test(name)
  || /^footer_/.test(name) || /_legend_.*_icon$/.test(name);
const authoredTextMatches = (element, value) => {
  const normalized = (text) => String(text || '').replace(/\s+/gu, ' ').trim();
  return Boolean(element.text && (element.referenceStructural || element.structural || staticName(element.name || ''))
    && normalized(textOf(element)) === normalized(linesOf(value).join('\n')));
};
const preserveAuthoredSize = (layout, element, value) => (layout.templateId === 'template_3' && /^(?:res(?:_year)?|digital_title|(?:imp|exp)_tot_\d+|import_source|sum_[1-6]_(?:imp|exp)|total_(?:import|export)_(?:value|year)|(?:import|export)_totals_unit|sov_r|sov_sour|(?:h_life_exp|inf_mort_5)_(?:value|year)|fdi_stock|fdi_stock_year|fdi_year|tour_dir_(?:empl|gdp)(?:_year)?|pop_primary_unit|gdp_cagr(?:_w)?(?:_caption)?|gdp_forecast_202[67]_caption|gdp_structure_headline|gdp_str_(?:source|year)|agro_source|(?:imp|exp)_ru_title|tr_ru_source)$/.test(element.semanticName || element.name))
  || authoredTextMatches(element, value);
const selectedCountries = new Set(countryList.map((country) => country.code));
const regionalBenchmark = /африк|аюс|africa|sub[ -]?saharan/iu;
const usable = (value) => value !== null && value !== undefined && value !== ''
  && !(typeof value === 'string' && /^#(?:N\/A|REF!|DIV\/0!|VALUE!|NAME\?|NUM!|NULL!)/i.test(value));
const rawValue = (data, element, sourceId) => {
  const keys = [element.targetId, element.id, sourceId, element.name];
  for (const key of keys) if (key && own(data, key) && usable(data[key])) return data[key];
  return undefined;
};
const rawText = (value, name) => {
  if (Array.isArray(value)) return withoutSizing(value.map((item) => Array.isArray(item) || item?.runs ? item : [item]));
  if (value && typeof value === 'object') return value.runs ? [withoutSizing(value)] : undefined;
  if (typeof value === 'number') {
    if (/^eth_value_[1-6]$/.test(name)) {
      return paragraphs(`${value.toLocaleString('ru-RU', { maximumFractionDigits: 3 })}%`);
    }
    const number = name === 'gdp_pc_ppp' ? value / 1000 : value;
    const formatted = number.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
    return paragraphs(/(?:_share|gdp_growth)$/.test(name) ? `${formatted}%` : formatted);
  }
  return String(value).split(/\r?\n/).map((line) => [line]);
};
const rawTable = (value) => {
  if (Array.isArray(value)) return { cells: value };
  return value && Array.isArray(value.cells) ? { ...value, cells: value.cells.map((row) => [...row]) } : undefined;
};
const withoutRegionalSeries = (chart) => !chart || !Array.isArray(chart.series) ? chart : {
  ...chart, series: chart.series.filter((series) => !regionalBenchmark.test(series.name || ''))
    .map((series) => ({ ...series })),
};
const hasChartData = (chart) => (chart?.nodes || []).some((node) => Number.isFinite(node.value))
  || (chart?.series || []).some((series) => (series.values || []).some(Number.isFinite));
const CONSUMPTION_CHART_ID = 'p2-consumption_chart';

const consumptionChartRecord = (record) => {
  const categories = record?.categories;
  const values = record?.series?.[0]?.values;
  if (!Array.isArray(categories) || !Array.isArray(values) || record.series.length !== 1
    || categories.length !== values.length || categories.some(label => typeof label !== 'string' || !label.trim())
    || values.some(value => !Number.isFinite(value) || value < 0 || value > 1)
    || !values.some(value => value > 0)) return null;
  return record;
};

const consumptionSubtitle = (record) => {
  const caption = 'Расходы населения, %';
  if (!record) return caption + ' – н/д';
  const year = String(record.sourceYear ?? '').trim();
  return /^(?:19|20)\d{2}$/u.test(year) ? caption + ', ' + year + ' г.' : caption;
};

const neutralTitles = {
  investors_title: 'Ключевые инвесторы', generation_title: 'Структура выработки электроэнергии',
  inbound_arrivals_title: 'Въездные туристические прибытия', airports_title: 'Аэропорты', ports_title: 'Порты',
  airports_caption: 'Аэропорты', ports_caption: 'Порты',
};
const generationShortName = (name) => ({
  'Нефтепродукты и прочее ископаемое топливо': 'Нефтепродукты',
  Ветроэнергетика: 'Ветер', Биоэнергетика: 'Биоэнергия', 'Солнечная энергетика': 'Солнце',
  Гидроэнергетика: 'Гидро', 'Атомная энергетика': 'АЭС', 'Прочие возобновляемые источники': 'Прочие ВИЭ',
}[name] || name);
const generationShare = (value) => {
  const percent = Number(value) * 100;
  if (percent > 0 && percent < 0.01) return '<0,01%';
  return `${percent.toLocaleString('ru-RU', { maximumFractionDigits: percent < 0.1 ? 2 : 1 })}%`;
};
const tradeCategoryLabel = (label) => {
  const coded = String(label ?? '').match(/^(\d{2,6})\s+(.+)$/u);
  if (coded) return `${coded[1]} ${tradeCategoryLabel(coded[2])}`;
  const families = {
    'Механическое оборудование': 'Мех. оборуд.', 'Электрооборудование': 'Эл. оборуд.',
    'Топливо и энергия': 'Топливо и энергия', 'Чёрные металлы': 'Чёрные металлы',
    'Жиры и масла': 'Жиры и масла', 'Органическая химия': 'Орг. химия',
    'Автомобили и транспорт': 'Авто и транспорт',
  };
  for (const [family, short] of Object.entries(families)) {
    if (String(label).startsWith(`${family} без `)) return `${short}${String(label).slice(family.length)}`;
  }
  return ({
    ...families,
    'Турбореактивные и газотурбинные двигатели': 'Турбореакт./газотурб. двиг.',
    'Части вычислительной и офисной техники': 'Части ЭВМ/офис. техники',
    'Драгоценные металлы и камни': 'Драгметаллы и камни',
    'Телефоны и аппаратура связи': 'Телефоны и связь',
    'Прочая химическая продукция': 'Прочая химпродукция',
    'Изделия из чёрных металлов': 'Изделия из чёрн. мет.',
    'Циклические углеводороды': 'Циклич. углеводороды',
    'Модули плоских дисплеев': 'Дисплейные модули',
    'Вычислительные машины': 'Вычисл. машины',
    'Товары без расшифровки': 'Без расшифровки',
  })[label] || label;
};
const educationFields = {
  school_enrollment_primary: 'primary_world', school_enrollment_secondary: 'secondary_world',
  school_enrollment_tertiary: 'tertiary_world', 'gov_exp_on_edu_%_gdp': 'gov_world',
};
const educationWorldSlots = {
  primary_sub_saharan_africa: ['primary_world', false], 'TextBox 3843': ['primary_world', true],
  secondary_sub_saharan_africa: ['secondary_world', false], 'TextBox 3839': ['secondary_world', true],
  tertiary_sub_saharan_africa: ['tertiary_world', false], tertiary_sub_saharan_africa_caption: ['tertiary_world', true],
  gov_sub_saharan_africa: ['gov_world', false], gov_sub_saharan_africa_caption: ['gov_world', true],
};
const educationNumber = (value) => {
  const raw = scalar(value).replace(/\s/gu, '').replace(/\*$/, '');
  const match = raw.match(/^([+-]?\d+(?:[.,]\d+)?)(?:%(?:ВВП)?)?$/u);
  const number = match ? Number(match[1].replace(',', '.')) : NaN;
  return Number.isFinite(number) && number > 0 ? number : null;
};
const educationSourceLabel = (value) => {
  const text = scalar(value).trim();
  const provider = text.replace(/^Источники?\s*:\s*/iu, '').trim();
  if (!usable(provider) || !/\p{L}/u.test(provider) || /^(?:н\/д|n\/a|нет данных|no data)$/iu.test(provider)) return '';
  return /^Источники?\s*:/iu.test(text) ? text : `Источник: ${provider}`;
};
const educationPercent = (number) => `${number.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
const educationYear = (value) => {
  const match = scalar(value).trim().match(/^((?:19|20)\d{2})(?:\s*г\.?)?$/u);
  const year = match ? Number(match[1]) : NaN;
  return Number.isInteger(year) && year <= new Date().getUTCFullYear() ? String(year) : '';
};
const neutralLabel = (element, name, sample) => {
  if (/^footer_/.test(name)) return true;
  if (/(?:_source|_year|_subtitle|_info|_note|_explanation)$/.test(name)) return false;
  if (regionalBenchmark.test(sample) || /Ган[аы]|Гане|Гану/iu.test(sample)) return false;
  if (/20\d{2}|\d\s*[%–/]|^[\s\d.,%−-]+$/u.test(sample)) return false;
  if (/^(?:status_id|status_dpi|mode_IPS_ru|debt_caption)$/.test(name)) return false;
  return Boolean(element.referenceStructural || staticName(name) || element.kind === 'line');
};

// Рубрики и фон сохраняются, новый содержательный текст остаётся динамическим.
export const prepareTemplateLayout = (sourceLayout) => {
  const layout = withTemplateAnnotations(sourceLayout);
  return {
  ...layout,
  sheets: (layout.sheets || []).map((sheet) => ({
    ...sheet,
    elements: (sheet.elements || []).map((element) => {
      const name = element.name || '';
      const dynamicLegend = /_legend_.*_text$/.test(name);
      const mapLegendImage = element.kind === 'image' && (element.groupPath || []).includes('infra_legend');
      const templateNavigation = /^nav_(?:key_information|economy_profile|external_relations)$/.test(name);
      const structural = element.referenceStructural || (!dynamicLegend && staticName(name))
        || element.kind === 'line' || element.structural === true;
      const outbound = layout.templateId === 'template_1' && /^outbound_arrivals_(?:chart|info|text|note)$/.test(name)
        ? 'p2-' + name
        : layout.templateId === 'template_3' && name === 'outbound_departures_chart' ? 'p2-outbound_arrivals_chart' : null;
      const outboundBinding = outbound ? { canonicalId: outbound, sourceId: outbound, referenceMatched: true,
        ...(element.chart ? { chart: { ...element.chart,
          series: (element.chart.series || []).map(series => ({ ...series, labels: {
            ...series.labels, showVal: true, showPercent: false, numFmt: '0%',
          } })),
        } } : {}),
      } : {};
      const authoredGrowthComparison = layout.templateId === 'template_3'
        && name === 'gdp_chart' && element.chart?.series?.length === 2;
      return { ...element, ...outboundBinding, structural: Boolean(structural || mapLegendImage || templateNavigation),
        ...(authoredGrowthComparison ? { authoredGrowthComparison: true } : {}),
        ...(mapLegendImage || templateNavigation ? { referenceStructural: true } : {}) };
    }),
  })),
  };
};

const chartName = (name) => ({
  import: 'p1-import_chart', export: 'p1-export_chart', investors: 'p1-investors_chart',
  tourism: 'p2-inbound_arrivals_chart', food: 'p2-food_chart', agro: 'p1-agro_chart',
  generation: 'p1-generation_chart', population_projection: 'p2-pop_chart',
}[name]);
const seriesLegend = (name, chart) => {
  if (!chart) return [];
  if (['investors', 'tourism'].includes(name)) {
    const values = chart.series?.[0]?.values || [];
    return (chart.categories || []).map((label, index) => ({
      text: `${label} ${Math.round(Number(values[index] || 0) * 100)}%`,
      color: chart.series?.[0]?.points?.[index] || chart.points?.[index],
    }));
  }
  let series = (chart.series || []).filter((item) => item.name && item.axis !== 'secondary');
  if (name === 'food') series = series.filter((item) => !/Африка|Итого/i.test(item.name)).reverse();
  return series.map((item) => ({ text: item.name, color: item.color }));
};

const countryTitle = (country, element, source) => {
  const sample = textOf(element);
  if (/^(?:ключевая информация|экономический профиль|внешнеэкономические связи)$/iu.test(sample.replace(/\s+/gu, ' ').trim())) {
    return withoutSizing(element.text.paragraphs);
  }
  const suffix = sample.match(/[:–—]\s*(ключевая информация|экономический профиль|внешнеэкономические связи)/iu)?.[1];
  if (suffix) return paragraphs(`${country.name}: ${suffix}`);
  return source['p1-title'] || paragraphs(country.name);
};

const gdpSeriesRole = (series) => {
  const name = series.name || '';
  const organization = series.forecastProvider === 'asian-development-bank' ? 'development-bank'
    : series.forecastProvider === 'world-bank' || /Всемирн(?:ый|ого)\s+банк|\b(?:World\s+Bank|WB)\b|(?:^|\s|,)ВБ(?:\s|,|$)/iu.test(name) ? 'world-bank'
    : /МВФ|\bIMF\b/iu.test(name) ? 'imf'
    : /АфБР|АБР|\b(?:AfDB|ADB)\b/iu.test(name) ? 'development-bank' : '';
  const benchmark = organization !== 'world-bank'
    && (regionalBenchmark.test(name) || /\bworld\b|(?:^|\s)Мир(?:\s|,|$)/iu.test(name));
  return organization ? `${benchmark ? 'region' : 'country'}:${organization}` : '';
};

const gdpForecastInfo = (series) => {
  if (!series) return null;
  const asian = series.forecastProvider === 'asian-development-bank';
  if (!asian && gdpSeriesRole(series) !== 'country:world-bank') return null;
  const short = asian ? 'АБР' : 'ВБ';
  const provider = asian ? 'Азиатский банк развития' : 'Всемирный банк';
  const edition = series.forecastEdition || (asian ? '2026-09' : '2026-06');
  const match = edition.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  const months = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const date = match ? `${months[Number(match[2]) - 1]} ${match[1]} г.` : '';
  return { short, provider, date, compact: match ? `${match[2]}.${match[1]}` : '', source: `${provider}${date ? ` – ${date}` : ''}` };
};

const russiaTradeLabels = (series) => {
  const labels = series.labels;
  if (!labels?.points) return labels;
  const points = { ...labels.points };
  for (const [index, point] of Object.entries(points)) {
    if (point?.numFmt !== '#,##0.00') continue;
    const value = series.values?.[index];
    const numFmt = value > 0 && value < .05 ? RUSSIA_TRADE_SMALL_LABEL_FORMAT : '#,##0.0';
    points[index] = { ...point, numFmt };
  }
  return { ...labels, points };
};

const completeChart = (element, source, text, templateId) => {
  if (!source) return source;
  const name = element.semanticName || element.name || '';
  const target = element.chart;
  let result = { ...source, series: (source.series || []).map((item) => ({ ...item })) };
  if (name === 'agro_chart') {
    // Изменение запасов хранится со знаком, а шкала объёмов начинается с нуля.
    result.valMin = 0;
    result.lockValMin = true;
  }
  if (name === 'ethnic_groups_chart' && target?.legend) result = nativeEthnicity(element, source);
  if (name === 'ethnic_groups_chart' && !target?.legend && Array.isArray(source.sourceIndices)) {
    const palette = target?.series?.[0]?.points || target?.points || [];
    result.series = result.series.map((series) => ({ ...series,
      points: source.sourceIndices.map((index) => palette[index - 1]),
      labels: { ...(series.labels || {}), showVal: false, showPercent: false, showCat: false, showSer: false, points: {} },
    }));
  }
  if (/^(import|export|imp_ru|exp_ru)_chart$/.test(name)) result.fullCategoryLabels = true;
  if (/^(import|export)_chart$/.test(name)) {
    const palette = target?.series || [];
    const isRemainder = item => /^(?:прочие|прочее)$/iu.test(item.name || '');
    const partners = result.series.some(isRemainder) ? palette.filter(item => !isRemainder(item)) : palette;
    const remaining = palette.find(isRemainder);
    if (templateId === 'template_3' && name === 'export_chart' && partners.length === 4 && remaining) {
      const other = result.series.find(isRemainder);
      const named = result.series.filter(series => !isRemainder(series));
      if (other && named.length > partners.length) {
        const folded = named.slice(partners.length);
        const values = other.values.map((share, i) => folded.reduce((sum, s) => sum + s.values[i], share));
        result.series = [...named.slice(0, partners.length), { ...other, values }];
      }
    }
    result.series = result.series.map((series, index) => ({
      ...series, color: (isRemainder(series) ? remaining : partners[index])?.color
        || (index === 4 && !isRemainder(series) ? '#B9C5CB' : series.color),
    }));
    result.categoryTitles = result.categories;
    result.categories = (result.categories || []).map(tradeCategoryLabel);
    if (target?.legend?.box && result.series.some((series) => String(series.name || '').length > 14)) {
      result.legendBox = { ...target.legend.box, x: .04, w: .78 };
    }
  }
  if (/^(imp_ru|exp_ru)_chart$/.test(name)) {
    result.categories = (result.categories || []).map(tradeCategoryLabel);
    result.series = result.series.map((series, index) => ({
      ...series, color: target?.series?.[index]?.color || series.color,
      labels: russiaTradeLabels(series),
    }));
    const top = Math.max(0, ...result.series.flatMap((series) => series.values || []).filter(Number.isFinite));
    if (name === 'exp_ru_chart' && result.categories.length && target?.plot?.h) {
      const rowHeight = element.box[3] * target.plot.h / result.categories.length;
      const categoryFont = target.axis?.catFont?.sz || 9.33;
      if (rowHeight < categoryFont * 1.2) {
        result.catSize = Math.min(categoryFont, rowHeight * .86);
        result.rowLabelSize = result.catSize;
      }
    }
    const intervals = name === 'exp_ru_chart' && element.box?.[2] <= 200 && top >= 1000 ? 2
      : name === 'imp_ru_chart' && element.box?.[2] <= 270 && top >= 10000 ? 3 : 0;
    if (intervals) {
      const rough = top * 1.05 / intervals;
      const power = 10 ** Math.floor(Math.log10(rough));
      const factor = [1, 2, 2.5, 5, 10].find((value) => value >= rough / power);
      result.valUnit = factor * power;
      result.valMax = Math.ceil(top * 1.05 / result.valUnit) * result.valUnit;
      result.valAuto = true;
    }
  }
  if (name === 'debt_treemap' && Array.isArray(result.nodes)) {
    result.nodes = result.nodes.map(node => Array.isArray(node.path) && node.path[node.path.length - 1] === 'Международные организации'
      ? { ...node, path: [...node.path.slice(0, -1), 'Межд. орг.'] } : node);
  }
  if (name === 'investors_chart') {
    result.categories = (result.categories || []).map(label => label === 'Брит. Виргинские о-ва' ? 'Брит. Вирг. о-ва' : label);
  }
  if (name === 'outbound_arrivals_chart' || name === 'outbound_departures_chart') {
    result.labelNumFmt = '0%';
    result.series = result.series.map(series => ({ ...series, format: '0%',
      labels: { ...series.labels, showVal: true, showPercent: false },
    }));
  }
  if (name === 'outbound_departures_chart' || (name === 'inbound_arrivals_chart' && element.targetPage === 3 && element.targetId === 'p3-inbound_arrivals_chart')) {
    result.pieLabelPosition = 'ctr';
    result.labelNumFmt = '0%';
    const legend = target?.legend?.box;
    if (name === 'outbound_departures_chart' && !source.authoredTourism && legend) {
      result.legendBox = { ...legend, x: .585, y: .06, w: .40, h: .90 };
    }
    const font = target?.series?.[0]?.labels?.font;
    result.series = result.series.map(series => ({
      ...series, labels: { ...series.labels, points: Object.fromEntries([0, 1, 2].map(index =>
        [index, { font: { ...font, color: '#FFFFFF' } }])) },
    }));
  }
  if (name === 'generation_chart') result.nativeTitle = 'Структура выработки электроэнергии, %';
  if (name === 'gdp_chart' && target?.series?.length === 2) {
    const country = result.series.find((item) => gdpSeriesRole(item) === 'country:imf');
    const benchmark = result.series.find((item) => gdpSeriesRole(item) === 'region:imf');
    if (country && benchmark) {
      result.series = element.authoredGrowthComparison ? [country, benchmark]
        : [country, benchmark, ...result.series.filter((item) => item !== country && item !== benchmark)];
      if (element.authoredGrowthComparison) result.keepAuthoredGrowthLabels = true;
    }
  }
  if (name === 'gdp_chart') {
    result.valAuto = false;
    const values = result.series.flatMap(series => series.values || []).filter(Number.isFinite);
    const axis = { ...target?.axis, valUnit: result.valUnit ?? target?.axis?.valUnit,
      valMin: result.valMin ?? target?.axis?.valMin, valMax: result.valMax ?? target?.axis?.valMax };
    const plotHeight = element.box?.[3] * (target?.plot?.h ?? .75);
    const tickGap = (axis.valFont?.sz || 9.33) * 1.25;
    if (niceScale(values, axis)?.ticks.length > Math.floor(plotHeight / tickGap) + 1) {
      const { max, ticks } = niceScale(values);
      const step = ticks[1] - ticks[0];
      result.valUnit = step;
      result.valMin = Math.floor(Math.min(0, ...values) / step) * step;
      result.valMax = max;
    }
    if (result.keepAuthoredGrowthLabels) {
      result.series = growthPointLabels(result.series, result.categories || target.categories, target);
    }
    result.series = result.series.map((series) => {
      const role = gdpSeriesRole(series);
      let index = role ? (target?.series || []).findIndex((item) => gdpSeriesRole(item) === role) : -1;
      if (['country:world-bank', 'country:development-bank'].includes(role) && index < 0) {
        index = (target?.series || []).findIndex((item) => gdpSeriesRole(item) === 'country:development-bank');
        if (index < 0) {
          const donor = (target?.series || []).findIndex((item) => gdpSeriesRole(item) === 'country:imf');
          if (donor >= 0) return { ...series, cloneSourceSeriesIndex: donor, color: '#C0DAEE' };
        }
      }
      if (index < 0) return series;
      return { ...series, sourceSeriesIndex: index, color: target.series[index].color || series.color };
    });
  }
  if (name === 'pop_chart') {
    if (target?.axis?.valMax <= 100) {
      result.series = result.series.map((item, index) => {
        const next = { ...item, values: (item.values || []).map((value) => (value === null || value === undefined ? null : value / (index < 3 ? 1000 : 1))) };
        delete next.labels;
        return next;
      });
      if (Number.isFinite(result.valUnit)) result.valUnit /= 1000;
      if (Number.isFinite(result.valMax)) result.valMax /= 1000;
      result.labelNumFmt = '#,##0.0';
    }
    result = populationChartStyle(element, result);
  }
  if (name === 'food_chart' && source.benchmarkScope === 'world' && target?.legend?.box) {
    result.legendBox = { ...target.legend.box, x: .70, y: .01, w: .30, h: .98 };
    result.legendSize = element.box?.[2] <= 230 ? 8 : target.legend.font?.sz || 8.79;
  }
  if (name === 'water_chart' && element.targetPage === 1) {
    const indices = [source.benchmarkCategoryIndex, source.countryCategoryIndex];
    if (indices.every(index => Number.isInteger(index) && index >= 0 && index < result.categories?.length)) {
      result.categories = indices.map(index => result.categories[index]);
      result.series = result.series.map(series => ({
        ...series, values: indices.map(index => series.values?.[index]),
        // Цвет столбца сравнения и страны берётся из нового макета.
        color: undefined, points: undefined,
      }));
    }
  }
  if (name === 'food_chart' && target?.series?.some((item) => item.axis === 'secondary')) {
    const totals = (result.categories || []).map((_, index) => result.series
      .reduce((total, item) => total + Number(item.values?.[index] || 0), 0));
    result.series.push({ name: 'Итого, ккал', values: totals, kind: 'line', axis: 'secondary' });
  }
  if (/^(import|export)_chart$/.test(name) && target?.categories?.some((label) => /\(\d/.test(label))) {
    const side = name.startsWith('import') ? 'import' : 'export';
    const totals = linesOf(text[`p1-${side}_total`] || []).slice(0, result.categories?.length || 0).reverse();
    result.categories = (result.categories || []).map((label, index) => totals[index] ? `${label} (${totals[index]})` : label);
  }
  if (name === 'roads_chart' && target?.categories?.some((label) => /\(\d/.test(label))) {
    const count = result.categories?.length || 0;
    result.categories = (result.categories || []).map((label, index) => {
      const km = scalar(text[`p2-roads_km_${count - index}`]);
      return km ? `${label} (${km.replace(/\s/g, '')})` : label;
    });
  }
  if (/^top_com_chart(?:_res_type_[12])?$/.test(name)) {
    const values = result.series.flatMap(series => series.values || []);
    const step = result.valUnit || niceScale(values)?.ticks[1] || .01;
    result.valAuto = true;
    result.valCeiling = 1;
    result.valUnit = Math.max(1, Math.ceil(step * 100 - 1e-9)) / 100;
    result.valNumFmt = '0%';
    result.labelNumFmt = RESOURCE_BAR_LABEL_FORMAT;
    result.series = result.series.map((series) => ({ ...series,
      labels: { ...series.labels, points: Object.fromEntries(
        Object.entries(series.labels?.points || {}).map(([index, label]) => {
          const point = { ...label };
          delete point.numFmt;
          delete point.text;
          return [index, point];
        })
      ) },
    }));
  }
  if (name === 'top_com_chart' && target?.categories?.some((label) => /\(\d/.test(label))) {
    const count = result.categories?.length || 0;
    result.categories = (result.categories || []).map((label, index) => {
      const rank = scalar(text[`p1-top_com_${count - index}_rank`]);
      return rank ? `${label} (${rank})` : label;
    });
  }
  return result;
};

const blankNewTable = (element) => {
  const agenda = /agenda/.test(element.name || '');
  const rows = element.table?.rows || [];
  return { cells: rows.map((row, rowIndex) => (row.cells || []).map((cell, columnIndex) => {
    const value = (cell.text?.paragraphs || []).map((paragraph) => scalar(paragraph.runs || [])).join('\n');
    if (rowIndex === 0) return value.replace(/20\d{2}\s*г\.,?\s*/g, '');
    return !agenda && columnIndex === 0 ? value : '';
  })) };
};

const digitalPlatformSphere = (value) => scalar(value).replace(/\s+/gu, ' ').trim().toLowerCase();

const digitalPlatformCell = (value) => {
  const text = scalar(value).trim();
  return usable(text) && !/^(?:[-–]+|н\/д|нет данных|место для аналитики|[xх]+)$/iu.test(text) ? text : '';
};

const digitalPlatformsTable = (element, input) => {
  const rows = new Map((input?.cells || []).map(row => [digitalPlatformSphere(row?.[0]), row]));
  const mergedSphere = 'госуслуги и цифровой id';
  const authoredRows = element.table?.rows || [];
  const cells = authoredRows.map((row, index) => {
    if (index === 0) return [];
    const sphere = digitalPlatformSphere(row.cells[0]?.text?.paragraphs);
    const supplied = input?.byRow ? input.cells[index - 1] : rows.get(sphere);
    const value = (column) => {
      const direct = digitalPlatformCell(supplied?.[column]);
      if (direct || input?.byRow || sphere !== mergedSphere) return direct || 'н/д';
      const legacy = ['госуслуги', 'цифровой id'].map(label => digitalPlatformCell(rows.get(label)?.[column]));
      return [...new Set(legacy.filter(Boolean))].join(' / ') || 'н/д';
    };
    const label = input?.byRow && digitalPlatformCell(supplied?.[0]);
    return [label && digitalPlatformSphere(label) !== sphere ? label : null, value(1), value(2)];
  });
  const result = { rowHeights: authoredRows.map(row => row.h), cells };
  if (input?.byRow) {
    result.cellScales = cells.map((row, index) => row.map((value, column) => {
      const cell = authoredRows[index].cells[column];
      if (!value || !cell.text) return null;
      const [top, right, bottom, left] = cell.margins || [0, 0, 0, 0];
      const text = {
        ...cell.text,
        pad: [left, top, right, bottom],
        paragraphs: [{ ...cell.text.paragraphs[0], lineSpacing: 1.2 }],
      };
      const box = [0, 0, element.table.cols[column], authoredRows[index].h];
      const { scale } = fitTemplateText({ box, text }, paragraphs(value));
      return scale < 1 ? scale : null;
    }));
  }
  return result;
};

const publicFinancesFields = { доходы: 'rev', расходы: 'exp', балансбюджета: 'def', госдолг: 'debt' };
const publicFinancesAmounts = { rev: 'rev_$_bln', exp: 'exp_$_mln', def: 'def_$_mln', debt: 'debt_$_bln' };
const publicFinancesLabel = (cell) => scalar(cell?.text?.paragraphs).replace(/\s+/gu, '').toLowerCase();
const publicFinancesPercent = (value) => {
  if (!Number.isFinite(value)) return '';
  const maximumFractionDigits = Math.abs(value) < 0.1 ? 2 : 1;
  return `${value.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits })}%`;
};

const publicFinancesDollars = (value) => {
  if (!Number.isFinite(value)) return '';
  const trillions = Math.abs(value) > 1000;
  const amount = (trillions ? value / 1000 : value).toLocaleString('ru-RU', {
    minimumFractionDigits: 1, maximumFractionDigits: 1,
  });
  return trillions ? amount + '\u00a0трлн' : amount;
};

const publicFinancesTable = (element, data, hasValues) => {
  const rows = element.table?.rows || [];
  const headers = (rows[0]?.cells || []).map(publicFinancesLabel);
  const average = headers.findIndex((label) => label.includes('%ввп') && label.includes('5лет'));
  const current = headers.findIndex((label, index) => label.includes('%ввп') && index !== average);
  const dollars = headers.findIndex((label) => label.includes('млрд$'));
  return {
    preserveRowHeights: true,
    cells: rows.map(({ cells }, index) => {
      if (index === 0) return headers.length === 2 ? [hasValues ? 'Показатель, 2025 г.' : 'Показатель'] : [];
      const field = publicFinancesFields[publicFinancesLabel(cells[0])];
      return cells.map((_, column) => {
        if (column === average) return field ? publicFinancesPercent(data[field + '_av']) : '';
        if (column === current) return field ? publicFinancesPercent(data[field]) : '';
        if (column === dollars) return field ? publicFinancesDollars(data[publicFinancesAmounts[field]]) : '';
        return null;
      });
    }),
  };
};

const authoredSingleLineWidth = (element, value) => {
  const font = element.text.paragraphs[0]?.runs[0];
  return Math.ceil(textWidth(scalar(value), font?.sz || 12, font?.font) + 4);
};

const placeGdpCards = (slots, local) => {
  const rows = ['gdp_n', 'gdp_ppp', 'gdp_pc_ppp'].map(metric => [
    slots.get(metric), slots.get(metric + '_unit'), slots.get(metric + '_rank'),
    slots.get(metric + '_rank_caption'),
  ]);
  const width = (element, label = local.text[element.id]) => scalar(label).trim()
    ? authoredSingleLineWidth(element, label) : 0;
  const after = (element, x, next, label) =>
    x + (element.text.pad?.[0] || 0) + width(element, label) - (next.text.pad?.[0] || 0);
  const columns = (cards) => {
    const unitX = Math.max(...cards.flatMap(([value, unit]) => [
      unit.box[0], after(value, value.box[0], unit),
    ]));
    const rankX = Math.max(...cards.flatMap(([, unit, rank]) => [
      rank.box[0], after(unit, unitX, rank, scalar(local.text[unit.id]).replace(/\s+США$/u, '')),
    ]));
    const rankCaptionX = Math.max(...cards.flatMap(([, , rank, caption]) => [
      caption.box[0], after(rank, rankX, caption),
    ]));
    return { unitX, rankX, rankCaptionX };
  };
  const common = columns(rows);
  const place = (element, x, expand) => {
    const [left, top, w, h] = element.box;
    const [padLeft = 0, , padRight = 0] = element.text.pad || [];
    const minWidth = expand ? width(element) + padLeft + padRight : w;
    if (left !== x || minWidth > w) local.boxes[element.id] = [x, top, Math.max(w, minWidth), h];
  };
  rows.forEach((row) => {
    const [value, unit, rank, caption] = row;
    const { unitX, rankX, rankCaptionX } = value.name === 'gdp_ppp' ? columns([row]) : common;
    place(value, value.box[0], true);
    place(unit, unitX, false);
    place(rank, rankX, true);
    place(caption, rankCaptionX, false);
  });
};

const authoredHeaderHeight = (element, value, width) => {
  const text = { ...element.text, paragraphs: element.text.paragraphs.map(paragraph => ({
    ...paragraph, lineSpacing: paragraph.lineSpacing || 1.12,
  })) };
  const [x, y, , height] = element.box;
  let bottom = 1;
  let top = height * 2;
  while (top - bottom > 1) {
    const test = Math.floor((bottom + top) / 2);
    if (fitTemplateText({ ...element, box: [x, y, width, test], text }, value).scale === 1) top = test;
    else bottom = test;
  }
  return top;
};

const worldResourceColumn = (slot, replacement, ranks, keepTemplateFonts) => {
  if (!slot?.chart?.plot || !replacement?.series?.length || !ranks.length) return null;
  const chart = applyContent(slot, { charts: { [slot.id]: replacement } }).chart;
  const numbers = chart.series.flatMap((series) => series.values || []).filter(Number.isFinite);
  const scale = niceScale(numbers, { ...chart.axis, valUnit: chart.valUnit ?? chart.axis?.valUnit,
    valMax: chart.valMax ?? chart.axis?.valMax, valCeiling: chart.valCeiling, valHeadroom: chart.valHeadroom });
  if (!scale?.max || !numbers.length) return null;
  const plot = { ...chart.plot };
  const dense = !keepTemplateFonts && (chart.categories?.length || 0) > 10;
  const rankFont = dense ? 5 : Math.max(9.33, ...ranks.flatMap((rank) => (rank.text?.paragraphs || [])
    .flatMap((paragraph) => (paragraph.runs || []).map((run) => run.sz || 0))));
  const options = { plotLeft: plot.x, plotRight: (1 - plot.x - plot.w) * slot.box[2], gap: 0, minGap: 10,
    rankFont, labelFont: dense ? 5 : chart.series[0]?.labels?.font?.sz || chart.font?.sz || 9.33,
    labelFormat: chart.labelNumFmt || chart.valNumFmt };
  const right = slot.box[0] + slot.box[2] - 2;
  const overflow = rankColumnRight(chart, slot.box, options) - right;
  if (overflow > 0) {
    const ratio = Math.max(...numbers) / scale.max;
    if (ratio > 0) plot.w = Math.max(.1, plot.w - overflow / (slot.box[2] * ratio));
  }
  return { plot, right };
};

const resourceChartsByType = {
  top_com_chart_res_type_1: 'Крупнотоннажное',
  top_com_chart_res_type_2: 'Малотоннажное',
};

const resourceTypeChart = (chart, data, text, type, forPowerPoint) => {
  const series = chart?.series?.[0];
  if (!series || !Array.isArray(chart.categories)) return null;
  const rows = chart.categories.flatMap((category, index) => {
    const position = chart.sourceIndices?.[index] ?? chart.categories.length - index;
    const value = series.values?.[index];
    if (data['top_' + position + '_res_type'] !== type || !Number.isFinite(value) || value <= 0 || value > 1
      || typeof category !== 'string' || !category.trim()) return [];
    const rank = data['top_com_' + position + '_rank'];
    const label = Number.isInteger(rank) && rank > 0 ? rank + '-е'
      : scalar(text['p1-top_com_' + position + '_rank']).trim();
    return [{ position, category: label ? category + ' (' + label + ')' : category, value, index }];
  });
  if (!rows.length) return null;

  // У двух диаграмм автора ось категорий maxMin. Веб разворачивает
  // горизонтальные ряды сам, поэтому в PPTX порядок кэша противоположный.
  if (forPowerPoint) rows.reverse();
  const points = Object.fromEntries(rows.flatMap(({ index }, output) => {
    const style = series.labels?.points?.[index];
    return style ? [[output, style]] : [];
  }));
  const values = rows.map(row => row.value);
  return {
    categories: rows.map(row => row.category),
    sourceIndices: rows.map(row => row.position),
    series: [{
      name: 'Доля в мировой добыче',
      values,
      format: series.format || chart.valNumFmt || '0%',
      labels: { ...series.labels, points },
    }],
    fullCategoryLabels: true,
  };
};

const alignResourceTypeAxes = (slots, charts) => {
  if (slots.length !== 2 || slots.some(slot => !hasChartData(charts['p1-' + slot.name]))) return;
  // Диаграммы имеют разные рамки. Начало полос — общая координата листа
  // с отступом под самые длинные подписи обеих диаграмм.
  const axisLeft = Math.ceil(Math.max(...slots.map(({ name, box, chart }) => {
    const font = chart.axis?.catFont;
    const categories = charts['p1-' + name].categories;
    return box[0] + Math.max(...categories.map(category => textWidth(category, font?.sz || 8, font?.font))) + 18;
  })));
  for (const { name, box: [left, , width, height] } of slots) {
    const chart = charts['p1-' + name];
    const x = (axisLeft - left) / width;
    chart.plot = { x, y: 10 / height, w: 1 - x - 24 / width, h: 1 - 30 / height };
    chart.plotLayout = true;
    chart.categoryLabelInset = 0;
  }
};

// Один канонический набор данных обслуживает обе новые раскладки.
export const prepareTemplateContent = (country, canonicalContent, targetLayout, { forPowerPoint = false } = {}) => {
  const keepTemplateFonts = forPowerPoint && targetLayout.templateId === 'template_3';
  const nativeTemplate1 = forPowerPoint && targetLayout.templateId === 'template_1';
  const authoredGrowthComparison = targetLayout.sheets.some(sheet =>
    sheet.elements.some(element => element.authoredGrowthComparison));
  const canonical = canonicalContent || {};
  const data = country.data || {};
  const selectedProfile = data.sourceProfile === 'selected-countries' || selectedCountries.has(country.code);
  const usePublicFinances = selectedProfile && targetLayout.templateId === 'template_3';
  const hasPublicFinances = usePublicFinances && Object.values(publicFinancesFields)
    .some((field) => [field, field + '_av', publicFinancesAmounts[field]].some((key) => Number.isFinite(data[key])));
  const charts = Object.fromEntries(Object.entries(canonical.charts || {})
    .map(([id, chart]) => [id, selectedProfile ? withoutRegionalSeries(chart) : chart]));
  if (targetLayout.templateId === 'template_3' && country.code === 'CHN'
    && !hasChartData(charts['p2-outbound_arrivals_chart'])) {
    // The authored tourism panel supplies the Chinese outbound split.
    const authored = targetLayout.sheets[2]?.elements.find(element => element.name === 'outbound_departures_chart')?.chart;
    if (authored) charts['p2-outbound_arrivals_chart'] = {
      categories: authored.categories,
      series: authored.series.map(({ values }) => ({ name: 'Выездные туристические поездки', values, format: '0%' })),
      sourceYear: 2025,
      authoredTourism: true,
    };
  }
  const consumption = targetLayout.templateId === 'template_3'
    ? consumptionChartRecord(charts[CONSUMPTION_CHART_ID] ?? data[CONSUMPTION_CHART_ID] ?? data.consumption_chart)
    : null;
  if (targetLayout.templateId === 'template_3') charts[CONSUMPTION_CHART_ID] = consumption;
  const currentEconomy = charts['p1-gdp_structure_treemap']?.econSharePrecision !== undefined;
  const source = Object.fromEntries(Object.entries(canonical.text || {}).map(([id, value]) => [id, withoutSizing(value)]));
  const resourceTypeSlots = targetLayout.templateId === 'template_3'
    ? (targetLayout.sheets[0]?.elements || []).filter(element => own(resourceChartsByType, element.name)) : [];
  const splitResources = resourceTypeSlots.length > 0;
  if (splitResources) {
    for (const [name, type] of Object.entries(resourceChartsByType)) {
      charts['p1-' + name] = resourceTypeChart(charts['p1-top_com_chart'], data, source, type, forPowerPoint);
    }
    alignResourceTypeAxes(resourceTypeSlots, charts);
  }
  const educationValue = (field) => {
    if (own(data, field) && educationNumber(data[field]) === null) return null;
    return educationNumber(source[`p2-${field}`]) ?? educationNumber(data[field]);
  };
  const educationWorld = selectedProfile && data.education_benchmark_scope === 'world';
  const healthProfile = selectedProfile && ['health', 'Sheet1'].includes(data.health_source_sheet);
  const worldFood = selectedProfile && data.food_benchmark_scope === 'world';
  const result = {
    ...canonical, text: source, charts, images: { ...canonical.images },
    tables: { ...canonical.tables }, boxes: {}, templateBoxes: {}, templateTextStyles: {}, hidden: [...(canonical.hidden || [])], pageOverrides: {},
  };
  const templateCountry = targetLayout.templateCountry || 'GHA';
  const ownTemplate = country.code === templateCountry;
  const entries = elementsOf(targetLayout);
  const newEducationHealth = targetLayout.templateId === 'template_3'
    && entries.some(({ page, element }) => page === 1 && element.name === 'health_world_legend');
  const worldResources = selectedProfile && data.resources_rank_scope === 'world';
  const resourceChart = entries.find(({ element }) => element.name === 'top_com_chart')?.element;
  const resourceRows = charts['p1-top_com_chart']?.categories?.length || 0;
  const resourcePanel = entries.find(({ element }) => element.name === 'top_com_rect')?.element;
  const denseResources = keepTemplateFonts && worldResources && resourceRows > 10 && resourceChart?.chart?.plot && resourcePanel;
  const resourceSlot = denseResources ? {
    ...resourceChart,
    box: [resourceChart.box[0], resourcePanel.box[1] + 28, resourceChart.box[2], resourcePanel.box[3] - 45],
    // PowerPoint reserves room for the horizontal axis within the chart frame.
    chart: { ...resourceChart.chart, plot: { ...resourceChart.chart.plot,
      y: .005, h: .995 - 20 / (resourcePanel.box[3] - 45) } },
  } : resourceChart;
  const resourceColumn = worldResources ? worldResourceColumn(resourceSlot,
    completeChart(resourceSlot || {}, charts['p1-top_com_chart'], source),
    entries.filter(({ element }) => /^top_com_\d+_rank$/.test(element.name || '')).map(({ element }) => element),
    keepTemplateFonts) : null;
  const population = charts['p2-pop_chart'];
  const populationPanel = selectedProfile && targetLayout.templateId === 'template_3'
    && entries.some(({ element }) => element.name === 'Единица населения');
  const populationInMillions = (year) => {
    const index = population?.categories?.findIndex((item) => String(item) === year) ?? -1;
    const values = population?.series?.filter((series) => series.kind !== 'line' && series.axis !== 'secondary')
      .slice(0, 3).map((series) => series.values?.[index]) || [];
    if (values.length !== 3 || !values.every(Number.isFinite)) return '';
    return (values.reduce((total, value) => total + value, 0) / 1000).toLocaleString('ru-RU',
      { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  };
  const population2025 = populationPanel ? populationInMillions('2025') : '';
  const population2050 = populationPanel
    ? (Number.isFinite(data.pop_2050) && data.pop_2050 > 0
      ? data.pop_2050.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      : populationInMillions('2050')) : '';
  const populationBox = (name) => entries.find(({ element }) => element.name === name)?.element.box;
  const populationArrow = populationPanel ? populationBox('arrow') : null;
  const earlierBox = populationPanel ? populationBox('pop') : null;
  const populationFont = 25.33;
  const earlierValueWidth = textWidth(population2025, populationFont);
  const earlierWidth = Math.ceil(earlierValueWidth) + 5;
  const forecastWidth = Math.ceil(textWidth(population2050, populationFont)) + 5;
  const populationShift = populationArrow && earlierBox
    ? Math.max(0, earlierBox[0] + earlierValueWidth + 3 - populationArrow[0]) : 0;
  const urbanPercent = data.urb_2025;
  const hasUrbanization = Number.isFinite(urbanPercent) && urbanPercent >= 0 && urbanPercent <= 100;
  const urbanSlots = populationPanel && hasUrbanization ? ['urb_title', 'urb_2025', 'urb_year']
    .map(populationBox).filter(Boolean) : [];
  let urbanShiftX = 0;
  let urbanShiftY = 0;
  const urbanTitle = populationBox('urb_title');
  const forecastBox = populationBox('pop_2050');
  const populationChartBox = populationBox('pop_chart');
  if (urbanSlots.length && urbanTitle && earlierBox && forecastBox && populationChartBox) {
    const urbanTop = Math.min(...urbanSlots.map(box => box[1]));
    const urbanBottom = Math.max(...urbanSlots.map(([, y, , height]) => y + height));
    const populationTop = Math.min(earlierBox[1], forecastBox[1]);
    const populationBottom = Math.max(earlierBox[1] + earlierBox[3], forecastBox[1] + forecastBox[3]);
    if (urbanTop < populationBottom && urbanBottom > populationTop) {
      const urbanEnd = Math.max(...urbanSlots.map(([x, , width]) => x + width));
      const room = Math.max(0, populationChartBox[0] - urbanEnd);
      const right = forecastBox[0] + populationShift + textWidth(population2050, populationFont);
      const required = Math.max(0, right + 4 - urbanTitle[0]);
      urbanShiftX = Math.min(required, room);
      if (required > room) urbanShiftY = populationBottom + 4 - urbanTop;
    }
  }
  const fertility = Object.fromEntries(['fert_rate', 'tfr_2050'].map((field) => {
    const value = field === 'fert_rate' ? (data.population_fert_rate ?? data.fert_rate) : data[field];
    return [field, Number.isFinite(value) && value > 0
      ? value.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : ''];
  }));
  const worldGDP = charts['p1-gdp_chart']?.series?.find((series) => gdpSeriesRole(series) === 'region:imf'
    && /\bworld\b|(?:^|\s)Мир(?:\s|,|$)/iu.test(series.name || ''));
  const forecastGDP = charts['p1-gdp_chart']?.series?.find((series) => gdpForecastInfo(series));
  const forecastInfo = gdpForecastInfo(forecastGDP);
  const forecastLegend = Boolean(forecastGDP && targetLayout.templateId === 'template_2');
  const benchmarkStyle = entries.find(({ element }) => element.name === 'gdp_chart')?.element.chart?.series
    ?.find((series) => gdpSeriesRole(series) === 'region:imf');
  const shapeFills = {};
  const keyByName = new Map();
  for (const key of Object.keys(source)) {
    const name = key.replace(/^p\d+-/, '');
    if (!keyByName.has(name)) keyByName.set(name, key);
  }
  const legends = {};
  for (const name of ['import', 'export', 'investors', 'tourism', 'food', 'agro', 'generation', 'population_projection']) {
    const element = ['import', 'export'].includes(name)
      ? entries.find((entry) => entry.element.name === `${name}_chart`)?.element : null;
    const chart = element ? completeChart(element, charts[chartName(name)], source) : charts[chartName(name)];
    legends[name] = seriesLegend(name, chart);
  }
  const generation = (charts['p1-generation_chart']?.series || [])
    .filter((series) => (series.values || []).some((value) => Number(value) > 0))
    .sort((first, second) => Number(second.values?.[0] || 0) - Number(first.values?.[0] || 0));
  const generationSlots = entries.filter(({ element }) => /^generation_legend_.*_text$/.test(element.name || ''));
  const compactGenerationLegend = targetLayout.templateId === 'template_2' && generation.length > generationSlots.length;
  const setPage = (page) => {
    if (!result.pageOverrides[page]) result.pageOverrides[page] = { text: {}, charts: {}, images: {}, tables: {}, boxes: {}, hidden: [] };
    return result.pageOverrides[page];
  };
  if (selectedProfile) {
    for (const page of new Set(entries.map(entry => entry.page))) {
      const names = entries.filter(entry => entry.page === page && /^eth_name_[1-6]$/.test(entry.element.name || ''));
      if (!names.length) continue;
      const top = Math.min(...names.map(entry => entry.element.box[1]));
      const bottom = Math.max(...names.map(entry => entry.element.box[1] + entry.element.box[3]));
      const height = bottom - top;
      const active = names.filter(entry => {
        const index = entry.element.name.match(/\d+$/)[0];
        return typeof data[`eth_name_${index}`] === 'string' && data[`eth_name_${index}`].trim()
          && Number.isFinite(data[`eth_value_${index}`]) && data[`eth_value_${index}`] >= 0;
      }).sort((first, second) => Number(first.element.name.match(/\d+$/)[0]) - Number(second.element.name.match(/\d+$/)[0]));
      const rows = active.map(({ element }) => {
        let low = 0;
        let high = height;
        for (let attempt = 0; attempt < 11; attempt += 1) {
          const middle = (low + high) / 2;
          const target = { ...element, box: [element.box[0], top, element.box[2], middle] };
          if (fitTemplateText(target, paragraphs(data[element.name])).scale >= .999) high = middle;
          else low = middle;
        }
        return { element, minimum: Math.ceil(high + 1) };
      });
      const required = rows.reduce((sum, row) => sum + row.minimum, 0);
      const extra = required <= height && rows.length ? (height - required) / rows.length : 0;
      let y = top;
      const local = setPage(page);
      for (const row of rows) {
        const index = row.element.name.match(/\d+$/)[0];
        const rowHeight = required > height ? row.minimum * height / required : row.minimum + extra;
        for (const name of [`eth_name_${index}`, `eth_value_${index}`, `eth_group_${index}_icon`]) {
          const target = entries.find(entry => entry.page === page && entry.element.name === name)?.element;
          if (!target) continue;
          const icon = name.endsWith('_icon');
          local.boxes[target.id] = [target.box[0], icon ? y + (rowHeight - target.box[3]) / 2 : y,
            target.box[2], icon ? target.box[3] : rowHeight];
        }
        y += rowHeight;
      }
    }
  }
  if (selectedProfile && targetLayout.templateId === 'template_3') {
    for (const { element, page } of entries.filter(entry => entry.element.name === 'pr_ru_list')) {
      const relations = entries.find(entry => entry.page === page && entry.element.name === 'ru_relations_text')?.element;
      const relationId = relations?.canonicalId || relations?.sourceId || 'p2-ru_relations_text';
      if (!scalar(source[relationId]).trim() && !usable(data.ru_relations_text)) {
        const panel = entries.find(entry => entry.page === page && entry.element.name === 'russia_rect')?.element;
        const bottom = panel ? panel.box[1] + panel.box[3] - 10 : element.box[1] + element.box[3];
        result.templateBoxes[element.id] = [element.box[0], element.box[1], panel ? Math.max(element.box[2], panel.box[0] + panel.box[2] - 10 - element.box[0]) : element.box[2], Math.max(element.box[3], bottom - element.box[1])];
        setPage(page).hidden.push(...entries.filter(entry => entry.page === page
          && /^ru_relations_(?:title|text)$/.test(entry.element.name)).map(entry => entry.element.id));
      }
    }
  }
  for (const { element, page } of entries) {
    const local = setPage(page);
    const id = element.id;
    const name = element.semanticName || element.name || id.replace(/^p\d+-/, '');
    if (element.hiddenDuplicate) { local.hidden.push(id); continue; }
    if (element.kind === 'image' && name === 'country_flag' && countryFlags[country.code]) {
      const flag = countryFlags[country.code];
      local.images[id] = { url: (process.env.PUBLIC_URL || '') + '/flags/' + flag + '.png', crop: null };
      continue;
    }
    const infraLegend = targetLayout.templateId === 'template_3' && selectedProfile && page === 1
      && (/^infra_legend_/.test(name) || (element.groupPath || []).includes('infra_map_legend'));
    const mapImage = canonical.images?.[WORLD_MAP_ID];
    if (infraLegend && name === 'infra_map_source' && (!mapImage || mapImage.worldMap)) {
      local.hidden.push(id);
      continue;
    }
    if (splitResources && (/^top_com_(?:chart|text|\d+_rank)$/.test(name)
      || (own(resourceChartsByType, name) && !hasChartData(charts['p1-' + name])))) {
      local.hidden.push(id);
      continue;
    }
    const sample = textOf(element);
    const sourceId = element.canonicalId || element.sourceId || keyByName.get(name) || id;
    let value = source[sourceId];
    const raw = rawValue(data, element, sourceId);
    if ((value === undefined || scalar(value) === '') && raw !== undefined && element.text) value = rawText(raw, name);
    if (targetLayout.templateId === 'template_3' && name === 'digital_platforms_source') {
      if (raw !== undefined) value = paragraphs(scalar(raw).trim());
      if (value === undefined) continue;
    }
    if (targetLayout.templateId === 'template_3' && name === 'consumption_subtitle') {
      value = paragraphs(consumptionSubtitle(consumption));
      result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
        wrap: element.text.wrap, preserveSize: true };
    }
    if (infraLegend && !scalar(value).trim()) {
      if (name === 'infra_legend_iron_text') value = paragraphs('Железная руда');
      if (name === 'infra_legend_limestone_text') value = paragraphs('Известняк');
      if (/^infra_legend_(?:capital|auto|rails_exist)_text$/.test(name)) value = element.text.paragraphs;
    }
    if (splitResources && name === 'top_com_source') {
      value = element.text.paragraphs;
      result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
        wrap: element.text.wrap, preserveSize: true };
    } else if (selectedProfile && ['template_1', 'template_3'].includes(targetLayout.templateId) && name === 'top_com_source') {
      const chart = entries.find(entry => entry.page === page && entry.element.name === 'top_com_chart')?.element;
      const caption = resourceSource(element, value, data, chart);
      if (caption) {
        value = caption.value;
        result.templateBoxes[id] = caption.box;
        result.templateTextStyles[id] = caption.style;
      }
    }
    const debtText = externalDebtText(element, value, data, targetLayout.templateId,
      entries.find(entry => entry.page === page && entry.element.name === 'debt_treemap')?.element);
    if (debtText) {
      value = debtText.value;
      if (debtText.box) local.boxes[id] = debtText.box;
      if (debtText.style) result.templateTextStyles[id] = debtText.style;
    }
    if (['dig', 'Sheet1'].includes(data.median_speed_fixed_internet_ookla_source_sheet) && name === 'median_speed_fixed_internet_ookla_year') {
      value = paragraphs(usable(data.median_speed_fixed_internet_ookla_year) ? `${data.median_speed_fixed_internet_ookla_year} г.` : '');
    }
    if (['dig', 'Sheet1'].includes(data.digital_metrics_source_sheet) && targetLayout.templateId === 'template_1') {
      if (name === 'digit_source') {
        value = [['Источники: ', { t: 'World Bank', href: data.ind_internet_source_url }, ', Global Findex,'],
          ['Data Center Map, Bestbroadbanddeals, Ookla']];
        result.templateBoxes[id] = [element.box[0], element.box[1], 245, 30];
        result.templateTextStyles[id] = { pad: element.text.pad, wrap: true, anchor: 'flex-start', preserveSize: true };
      }
      if (name === 'median_speed_fixed_internet_ookla_source') local.hidden.push(id);
    }
    const digitalStyle = digitalMetricStyle(element, data);
    if (digitalStyle && scalar(value).trim()) {
      if (digitalStyle.box) result.templateBoxes[id] = digitalStyle.box;
      result.templateTextStyles[id] = digitalStyle.style;
    }
    if (worldFood && name === 'food_africa_total') value = source['p2-food_world_total'] || value;
    if (selectedProfile && /^food_(?:world|country|africa)_total$/.test(name) && !hasChartData(charts['p2-food_chart'])) value = paragraphs('');
    if (selectedProfile && targetLayout.templateId === 'template_1' && name === 'tourism_note'
      && source['p2-tourism_source']) {
      const note = scalar(value).replace(/Источник:\s*(?:WTTC|World Travel & Tourism Council)\.?\s*/iu, '').trim();
      value = paragraphs(note);
    }
    if (selectedProfile && targetLayout.templateId === 'template_3' && name === 'languages_religions_text') {
      const religions = linesOf(value).find(line => line.startsWith('Религии: '));
      value = authoredLanguages(element, data, religions);
      if (religions && fitTemplateText(element, value).scale < 1) {
        const panel = entries.find(entry => entry.page === page && entry.element.name === 'pop_rect')?.element;
        if (panel) {
          const [x, y, width, height] = element.box;
          const [, top, , panelHeight] = panel.box;
          local.boxes[id] = [x, y, width, Math.max(height, top + panelHeight - y - 8)];
        }
      }
      result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
        wrap: element.text.wrap, preserveSize: true };
    }
    if (selectedProfile && targetLayout.templateId === 'template_1' && name === 'pol_text' && Array.isArray(value)) {
      value = [...value];
      while (value.length > 1 && !scalar(value[value.length - 1]).trim()) value.pop();
    }
    if (selectedProfile && targetLayout.templateId === 'template_1' && name === 'pr_ru_list' && Array.isArray(value)
      && element.text?.paragraphs?.[0]?.runs?.[0]?.b) {
      value = [['Российские компании и проекты'], ...value];
    }
    if (selectedProfile && name === 'investors_source' && scalar(value).trim()) {
      result.templateBoxes[id] = targetLayout.templateId === 'template_3'
        ? [element.box[0], element.box[1], element.box[2], Math.max(32, element.box[3])]
        : [element.box[0], element.box[1], Math.max(285, element.box[2]), element.box[3]];
    }
    if (selectedProfile && targetLayout.templateId === 'template_3' && name === 'fdi_stock') {
      result.templateBoxes[id] = [element.box[0], element.box[1], Math.max(250, element.box[2]), element.box[3]];
    }
    if (selectedProfile && ['template_1', 'template_3'].includes(targetLayout.templateId)) {
      const chart = entries.find(entry => entry.page === page && entry.element.name === 'agro_chart')?.element;
      const style = agroTextStyle(element, chart);
      if (style && scalar(value).trim()) {
        const display = agroDisplayLabel(scalar(value), targetLayout.templateId);
        if (display !== scalar(value)) value = paragraphs(display);
        result.templateBoxes[id] = style.box;
        result.templateTextStyles[id] = style.style;
      }
    }
    if (selectedProfile && targetLayout.templateId === 'template_3' && name === 'pol_text' && source['p1-pol_text_brief']) {
      value = source['p1-pol_text_brief'];
    }
    if (selectedProfile && targetLayout.templateId === 'template_3' && name === 'ethnic_groups_source' && element.nativeEmptyField) {
      value = authoredEthnicitySource(value, charts['p1-ethnic_groups_chart'], data);
    }
    const ethnicField = name.match(/^eth_(?:name|value)_([1-6])$/);
    if (selectedProfile && ethnicField) {
      const index = ethnicField[1];
      const valid = typeof data[`eth_name_${index}`] === 'string' && data[`eth_name_${index}`].trim()
        && Number.isFinite(data[`eth_value_${index}`]) && data[`eth_value_${index}`] >= 0;
      if (!valid) value = paragraphs('');
      else if (name.startsWith('eth_value_')) value = paragraphs(`${Math.round(data[name])}%`);
    }
    const ethnicIcon = name.match(/^eth_group_([1-6])_icon$/);
    if (selectedProfile && ethnicIcon) {
      const index = ethnicIcon[1];
      if (!(typeof data[`eth_name_${index}`] === 'string' && data[`eth_name_${index}`].trim()
        && Number.isFinite(data[`eth_value_${index}`]) && data[`eth_value_${index}`] >= 0)) local.hidden.push(id);
    }
    const resourceRank = worldResources && name.match(/^top_com_(\d+)_rank$/);
    if (resourceRank) {
      const index = Number(resourceRank[1]) - 1;
      if (index >= resourceRows || !scalar(value)) local.hidden.push(id);
      else if (resourceSlot?.chart?.plot) {
        const plot = resourceColumn?.plot || resourceSlot.chart.plot;
        const center = resourceSlot.box[1] + resourceSlot.box[3] * (plot.y + plot.h * (index + .5) / resourceRows);
        local.boxes[id] = [resourceColumn ? resourceColumn.right - element.box[2] : element.box[0],
          center - element.box[3] / 2, element.box[2], element.box[3]];
        result.templateTextStyles[id] = { pad: [0, 0, 0, 0], wrap: false, anchor: 'center' };
        const run = { t: scalar(value) };
        value = [{ align: 'right', runs: [run] }];
        if (resourceRows > 10) {
          const height = resourceSlot.box[3] * plot.h / resourceRows;
          local.boxes[id][1] = center - height / 2;
          local.boxes[id][3] = height;
          if (!keepTemplateFonts) run.sz = 5;
          result.templateTextStyles[id].preserveSize = true;
        }
      }
    }
    if (worldResources && !resourceRows && name === 'top_com_text') local.hidden.push(id);
    if (resourceColumn && resourceRows && name === 'top_com_text') {
      local.boxes[id] = [resourceColumn.right - element.box[2], ...element.box.slice(1)];
    }
    if (denseResources && resourceColumn && name === 'top_com_text') {
      local.boxes[id][1] = resourceSlot.box[1] - element.box[3];
    }
    if (denseResources && name === 'top_com_info') {
      const heading = entries.find(entry => entry.element.name === 'res_title_rect')?.element;
      if (heading) local.boxes[id] = [heading.box[0] + heading.box[2] + 8, heading.box[1], ...element.box.slice(2)];
    }
    if (denseResources && name === 'top_com_source') {
      const bottom = resourcePanel.box[1] + resourcePanel.box[3];
      local.boxes[id] = [element.box[0], bottom - 16,
        resourcePanel.box[2] - (element.box[0] - resourcePanel.box[0]) - 7, 16];
      delete result.templateBoxes[id];
    }
    if (/_title_rect$/.test(name) && sample.trim() && !placeholder(sample) && neutralLabel(element, name, sample)) {
      value = withoutSizing(element.text.paragraphs);
    }
    if (typeof element.referenceLabel === 'string' && !(name === 'digit_source' && ['dig', 'Sheet1'].includes(data.digital_metrics_source_sheet))) {
      const worldDigitalBenchmark = targetLayout.templateId === 'template_3'
        && (name === 'price_mob_internet_benchmark' || element.semanticName === 'fixed_internet_world_reference');
      value = worldDigitalBenchmark ? element.text.paragraphs : paragraphs(element.referenceLabel);
    }
    if (selectedProfile && targetLayout.templateId === 'template_3' && /^Этнический состав/u.test(sample)
      && ['ethnic_groups_title', 'TextBox 6'].includes(name)) {
      value = element.text.paragraphs;
      if (data.eth_source_basis === 'citizenship') {
        value = source['p1-ethnic_groups_title'] || paragraphs('Гражданство жителей');
        const [x, y, width, height] = element.box;
        local.boxes[id] = [x, y, width + 12, height];
      }
      result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
        wrap: element.text.wrap, preserveSize: true };
    }
    if (selectedProfile && name === 'pop_primary_unit') {
      const slot = entries.find(entry => entry.element.name === 'pop_chart')?.element;
      const unit = populationChartStyle(slot, charts['p2-pop_chart'])?.populationUnit;
      value = paragraphs(`${unit === 'тыс. человек' ? 'тыс. чел' : 'млн чел'}${sample.endsWith('.') ? '.' : ''}`);
    }
    if (selectedProfile && targetLayout.templateId === 'template_3' && /^tour_dir_(?:empl|gdp)$/.test(name)) {
      result.templateBoxes[id] = [element.box[0], element.box[1], Math.max(100, element.box[2]), element.box[3]];
    }
    if (selectedProfile && targetLayout.templateId === 'template_1') {
      if (/^(?:import|export)_total(?:_row\d+)?$/.test(name) && element.box[2] < 50) {
        local.boxes[id] = [element.box[0], element.box[1], 38.5, element.box[3]];
        result.templateTextStyles[id] = { pad: [0, 0, 0, 0], wrap: false, anchor: 'flex-start', preserveSize: true };
      }
      if (name === 'import_source' && scalar(value).trim()) {
        const noteSlot = entries.find((entry) => entry.page === page && entry.element.name === 'TextBox 3671')?.element;
        const note = noteSlot && source[noteSlot.canonicalId || noteSlot.sourceId || noteSlot.id];
        if (scalar(note).trim() && !scalar(value).includes(scalar(note).trim())) {
          value = [[...inlineRuns(value), ' ', ...inlineRuns(note)]];
        }
        if (noteSlot) local.hidden.push(noteSlot.id);
        result.templateBoxes[id] = [element.box[0], element.box[1], Math.max(320, element.box[2]), element.box[3]];
        result.templateTextStyles[id] = { pad: [3, 1, 3, 1], wrap: true, anchor: 'flex-start', preserveSize: true };
      }
      const tradeSide = ['import', 'export'].find((side) => (element.groupPath || []).includes(side) || element.group === side);
      if (tradeSide && name === 'TextBox 1' && /млн[\s\S]*долл\.\s*США/u.test(sample)) {
        local.boxes[id] = [element.box[0], element.box[1] - 12, element.box[2], element.box[3]];
      }
      if (tradeSide && element.kind === 'line' && (element.box[2] === 0 || element.box[3] <= 1)) {
        const total = entries.find((entry) => entry.page === page && entry.element.name === `${tradeSide}_total`)?.element;
        if (total && element.box[0] > total.box[0] - 12) {
          const x = Math.min(element.box[0], total.box[0] - 4);
          local.boxes[id] = [x, element.box[1],
            Math.max(0, Math.min(element.box[2], total.box[0] - 2 - x)), element.box[3]];
        }
      }
      if (name === 'TextBox 3613' && scalar(value) && fitTemplateText(element, value).scale < .85) {
        local.boxes[id] = [element.box[0], 376, element.box[2], 43];
      }
      if (nativeTemplate1 && /^(?:import_subtitle|TextBox 3613)$/.test(name) && scalar(value).trim()) {
        const [x, y, width, height] = element.box;
        const [left, , right] = element.text.pad;
        if (authoredSingleLineWidth(element, value) > width - left - right) {
          if (name === 'import_subtitle') {
            const panel = entries.find(entry => entry.page === page && entry.element.name === 'trade_rect')?.element;
            const wide = panel ? Math.max(width, panel.box[0] + panel.box[2] - x - 2) : width;
            local.boxes[id] = [x, y - 2.4, wide, Math.max(height, 40)];
          } else if (!local.boxes[id]) {
            local.boxes[id] = [x, y - 12, width, Math.max(height, 40)];
          }
        }
      }
    }
    if (selectedProfile && targetLayout.templateId === 'template_3' && /^(?:import|export)_total(?:_row\d+)?$/.test(name)) {
      const panel = entries.find(entry => entry.page === page && entry.element.name === 'trade_rect')?.element;
      const width = keepTemplateFonts && panel ? panel.box[0] + panel.box[2] - element.box[0] + element.text.pad[2] - 4
        : Math.max(44.11, element.box[2]);
      local.boxes[id] = [element.box[0], element.box[1], width, element.box[3]];
      result.templateTextStyles[id] = {
        pad: keepTemplateFonts ? element.text.pad : [0, 0, 0, 0], wrap: false,
        anchor: keepTemplateFonts ? 'center' : element.text.anchor || 'center', preserveSize: true,
      };
    }
    if (keepTemplateFonts && page === 3 && name === 'TextBox 1' && /^млн\s*долл\./u.test(sample)) {
      local.boxes[id] = [element.box[0], element.box[1] - 8, ...element.box.slice(2)];
    }
    if (selectedProfile && name === 'sov_r' && targetLayout.templateId === 'template_3') {
      const caption = entries.find(entry => entry.page === page && entry.element.name === 'sov_sour')?.element;
      result.templateBoxes[id] = [element.box[0], element.box[1], Math.max(element.box[2], caption?.box[2] || element.box[2]), element.box[3]];
      value = paragraphs(scalar(value).trim());
    }
    if (selectedProfile && name === 'sov_sour' && /^суверенный рейтинг(?:\s|$)/iu.test(sample)) {
      const agency = scalar(value).trim();
      const label = sample.match(/^суверенный рейтинг/iu)[0];
      value = paragraphs(`${label}${agency ? ` ${agency}` : ''}`);
    }
    const educationWorldSlot = educationWorld && educationWorldSlots[name];
    if (healthProfile && name === 'h_spend_sh_gdp' && scalar(value) && targetLayout.templateId === 'template_2') {
      value = paragraphs(`${scalar(value).replace(/\s*ВВП$/u, '')} ВВП`);
    }
    if (healthProfile && name === 'health_source') {
      const authoredSource = targetLayout.templateId === 'template_1'
        || (targetLayout.templateId === 'template_3' && sample.trim() === 'Источник: Всемирный банк, ВОЗ');
      value = authoredSource
        ? element.text.paragraphs
        : paragraphs(targetLayout.templateId === 'template_2' ? '*На 1 000 живорождений.' : '');
    }
    if (targetLayout.templateId === 'template_3' && name === 'inf_mort') {
      const [x, y, width, height] = element.box;
      const benchmark = entries.find(entry => entry.page === page && ['inf_mort_world_reference', 'inf_mort_5_benchmark_value'].includes(entry.element.name)
        && entry.element.box[0] > x && Math.abs(entry.element.box[1] - y) < height / 2)?.element;
      if (benchmark) {
        const benchmarkTextLeft = benchmark.box[0] + benchmark.text.pad[0];
        local.boxes[id] = [x, y, Math.max(width, benchmarkTextLeft - x), height];
      }
    }
    if (healthProfile && ['h_life_exp_value', 'inf_mort_5_value'].includes(name) && scalar(value).trim()) {
      local.boxes[id] = [element.box[0], element.box[1], Math.max(60, element.box[2]), element.box[3]];
    }
    if (selectedProfile && own(educationFields, name)) {
      const number = educationValue(name);
      const display = newEducationHealth && name.startsWith('school_') && number !== null
        ? Math.round(educationNumber(data[name]) ?? number) : number;
      value = paragraphs(display === null ? '' : `${educationPercent(display)}${name === 'gov_exp_on_edu_%_gdp' ? ' ВВП' : ''}`);
    }
    if (selectedProfile && name.endsWith('_year') && own(educationFields, name.slice(0, -5))) {
      const metric = name.slice(0, -5);
      const national = educationValue(metric) === null ? '' : educationYear(own(data, name) ? data[name] : value);
      const worldKey = educationFields[metric];
      const benchmark = educationWorld ? educationNumber(data[worldKey]) : null;
      const benchmarkYear = educationYear(data[`${worldKey}_year`]);
      const nationalText = national ? `${national} г.` : '';
      const worldText = benchmark === null ? '' : `Мир – ${educationPercent(benchmark)}${benchmarkYear ? ` (${benchmarkYear})` : ''}`;
      value = paragraphs(targetLayout.templateId === 'template_2' ? [nationalText, worldText].filter(Boolean).join('; ') : nationalText);
    }
    if (educationWorldSlot) {
      const [key, caption] = educationWorldSlot;
      const number = educationNumber(data[key]);
      const year = educationYear(data[`${key}_year`]);
      const benchmark = targetLayout.templateId === 'template_3' && key !== 'gov_world' && number !== null
        ? Math.round(number) : number;
      value = paragraphs(number === null ? '' : caption ? `Мир${year ? `, ${year} г.` : ''}` : educationPercent(benchmark));
      if (!caption && targetLayout.templateId === 'template_3' && element.text?.paragraphs?.length > 1) {
        value = [...value, ...element.text.paragraphs.slice(1)];
        result.templateTextStyles[id] = { pad: element.text.pad, wrap: element.text.wrap !== false,
          anchor: element.text.anchor || 'flex-start', preserveSize: true };
      }
      if (caption && targetLayout.templateId === 'template_3' && element.box[2] < 60) {
        value = paragraphs(number === null ? '' : `Мир${year ? `, ${year}` : ''}`);
        result.templateTextStyles[id] = { pad: [0, 4.8, 0, 4.8], wrap: false, anchor: 'flex-start', preserveSize: true };
      }
    }
    if (targetLayout.templateId === 'template_3' && name === 'edu_source') {
      const hasEducationData = Object.entries(educationFields).some(([field, world]) =>
        educationValue(field) !== null || (educationWorld && educationNumber(data[world]) !== null));
      const supplied = educationSourceLabel(value) || educationSourceLabel(raw);
      value = paragraphs(supplied || (hasEducationData ? sample : ''));
    }
    if (selectedProfile && name === 'edu_explanation') {
      const filled = Object.keys(educationFields).some((field) => field.startsWith('school_') && educationValue(field) !== null);
      const providerValue = own(data, 'edu_source') ? data.edu_source : source['p2-edu_source'];
      const provider = usable(providerValue) ? scalar(providerValue).replace(/^Источник:\s*/u, '').trim().replace(/\.$/u, '') : '';
      value = paragraphs(filled ? `Валовой охват = все учащиеся / население нормативного возраста. Значение может превышать 100%.${provider ? ` Источник: ${provider}.` : ''}` : '');
    }
    if (element.kind === 'table') {
      const table = rawTable(raw);
      if (targetLayout.templateId === 'template_3' && name === 'digital_platforms_table') {
        const supplied = table || rawTable(canonical.tables?.[sourceId]) || rawTable(country.tables?.[sourceId]);
        local.tables[id] = digitalPlatformsTable(element, supplied);
      } else if (table) local.tables[id] = table;
      else if (usePublicFinances && name === 'public_finances_table') {
        local.tables[id] = publicFinancesTable(element, data, hasPublicFinances);
      }
    }
    if (hasPublicFinances && name === 'public_finances_source' && !scalar(value).trim()) {
      value = paragraphs(sample);
    }
    if (targetLayout.templateId === 'template_3' && /^(?:consumption[ _]chart)$/u.test(name) && element.chart) {
      local.charts[id] = consumption && completeChart(element, consumption, source);
      if (!consumption) local.hidden.push(id);
    } else if (element.chart && raw && typeof raw === 'object' && (raw.series || raw.nodes)) {
      local.charts[id] = completeChart(element, selectedProfile ? withoutRegionalSeries(raw) : raw, source);
    }
    if (element.kind === 'image' && raw && (typeof raw === 'string' || raw.url)) {
      local.images[id] = typeof raw === 'string' ? { url: raw } : { ...raw };
    }
    if (name === 'title') {
      value = targetLayout.templateId === 'template_3' ? paragraphs(country.name) : countryTitle(country, element, source);
      if (targetLayout.templateId === 'template_3') {
        const navigation = entries.filter(entry => entry.page === page && /^nav_/.test(entry.element.name || ''));
        const right = navigation.length ? Math.min(...navigation.map(entry => entry.element.box[0])) - 12 : element.box[0] + element.box[2];
        result.templateBoxes[id] = [element.box[0], element.box[1], Math.max(element.box[2], right - element.box[0]), element.box[3]];
      }
    }
    if (selectedProfile && name === 'pop_subtitle') {
      value = paragraphs(populationTrendTitle(charts['p2-pop_chart']));
    }
    if (selectedProfile && name === 'pop_source' && targetLayout.templateId === 'template_3'
      && /^Источник:\s*ООН, WPP 2024$/u.test(sample.trim())) value = withoutSizing(element.text.paragraphs);
    if (selectedProfile && name === 'pop_source') {
      const slot = entries.find(entry => entry.element.name === 'pop_chart')?.element;
      const unit = populationChartStyle(slot, charts['p2-pop_chart'])?.populationUnit;
      if (unit) value = paragraphs((scalar(value) || sample).replace(/(?:млн|тыс\.?)\s*человек/gu, unit));
    }
    if (name === 'food_title' && /^Продовольствие\s+и\s+вода\s*$/iu.test(sample)) value = paragraphs(sample);
    if (name === 'rail_km' && element.text?.paragraphs?.length === 1 && !/действующ/i.test(sample)) {
      value = [source[sourceId]?.[0] || ['']];
    }
    const row = name.match(/^(import_total|export_total)_row(\d+)$/);
    if (row) value = [source[`p1-${row[1]}`]?.[Number(row[2]) - 1] || ['']];
    if (/^(import|export)_total$/.test(name)
      && entries.some((entry) => entry.page === page && entry.element.name === `${name}_row2`)) {
      value = [source[`p1-${name}`]?.[0] || ['']];
    }
    if (name === 'gdp_legend_country_text') value = paragraphs(`${country.name}, МВФ`);
    if (name === 'gdp_legend_africa_text') value = paragraphs(worldGDP ? 'Мир, МВФ' : selectedProfile ? '' : 'Африка, МВФ');
    if (name === 'gdp_legend_africa_icon' && worldGDP && benchmarkStyle?.color) shapeFills[id] = benchmarkStyle.color;
    if (forecastLegend && name === 'gdp_legend_country_text') {
      const countryStyle = entries.find((entry) => entry.element.name === 'gdp_chart')?.element.chart?.series
        ?.find((series) => gdpSeriesRole(series) === 'country:imf');
      value = [[{ t: '■', color: countryStyle?.color || '#3F94CE' }, ` ${country.name}, МВФ   `,
        ...(worldGDP ? [{ t: '■', color: benchmarkStyle?.color || '#112C3F' }, ' Мир, МВФ   '] : []),
        { t: '■', color: '#C0DAEE' }, ` ${forecastInfo.short} (прогноз)`]];
      result.templateBoxes[id] = [element.box[0], element.box[1], 456, element.box[3]];
    }
    if (forecastLegend && /^(?:gdp_legend_country_icon|gdp_legend_africa_(?:text|icon))$/.test(name)) local.hidden.push(id);
    if (forecastGDP && name === 'gdp_note') {
      const chart = charts['p1-gdp_chart'];
      const forecasts = (chart?.categories || []).map((year, index) => ({ year, number: forecastGDP.values?.[index] }))
        .filter(({ year, number }) => Number(year) >= 2026 && Number.isFinite(number))
        .map(({ year, number }) => `${year} – ${number.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`);
      const providerMention = forecastInfo.short === 'АБР'
        ? /Азиатск(?:ий|ого)\s+банк/iu : /Всемирн(?:ый|ого)\s+банк/iu;
      if (forecasts.length && targetLayout.templateId === 'template_2' && Number.isFinite(data.CAGR)) {
        const cagr = data.CAGR.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
        value = paragraphs(`Среднегодовой рост 2021–2025 – ${cagr}%. ${forecastInfo.short}${forecastInfo.compact ? ` (${forecastInfo.compact})` : ''}: ${forecasts.join('; ')}.`);
      } else if (forecasts.length && !providerMention.test(scalar(value))
        && !new RegExp(`(?:^|\\s)${forecastInfo.short}(?:\\s|[,(.:]|$)`, 'iu').test(scalar(value))) {
        value = [...(Array.isArray(value) ? value : []), [`Прогноз ${forecastInfo.short}${forecastInfo.date ? ` (${forecastInfo.date})` : ''}: ${forecasts.join('; ')}.`]];
      }
    }
    if (name === 'gdp_growth') {
      const chart = charts['p1-gdp_chart'];
      const index = chart?.categories?.indexOf('2025') ?? -1;
      const series = chart?.series?.find((item) => gdpSeriesRole(item) === 'country:imf');
      const number = series?.values?.[index];
      if (Number.isFinite(number)) value = paragraphs(`${number.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`);
    }
    if (!selectedProfile && targetLayout.templateId === 'template_2' && name === 'gdp_note') {
      const chart = charts['p1-gdp_chart'];
      const imf = chart?.series?.find((item) => /МВФ/.test(item.name || '') && !/Африка/.test(item.name || ''));
      const adb = chart?.series?.find((item) => /АфБР|АБР/.test(item.name || ''));
      const at = (series, year) => series?.values?.[(chart?.categories || []).findIndex((item) => String(item) === String(year))];
      const recent = [2021, 2022, 2023, 2024, 2025].map((year) => at(imf, year)).filter(Number.isFinite);
      const format = (number) => number.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
      if (recent.length) {
        const average = recent.reduce((sum, number) => sum + number, 0) / recent.length;
        const forecasts = [2026, 2027].filter((year) => Number.isFinite(at(adb, year)))
          .map((year) => `${year} – ${format(at(adb, year))}%`).join('; ');
        const forecastSource = selectedProfile ? ((adb?.name || '').match(/АфБР|АБР/u)?.[0] || 'источника') : 'АфБР';
        value = paragraphs(`Средний рост в 2021–2025 гг. – ${format(average)}%.${forecasts ? ` Прогноз ${forecastSource}: ${forecasts}.` : ''}`);
      }
    }
    if (/^gdp_(?:n|pc_ppp|growth)_year$/.test(name)) {
      if (!selectedProfile) value = paragraphs(sample);
      else {
        const year = data[name] ?? (name === 'gdp_pc_ppp_year' ? data.gdp_n_year : undefined)
          ?? (name === 'gdp_growth_year' && usable(data.gdp_2025_imf) ? 2025 : undefined);
        value = paragraphs(usable(year) ? `${year} г.${name === 'gdp_growth_year' ? ', МВФ' : ''}` : '');
      }
    }
    if (name === 'imp_ru_title' && /Россия в импорте/.test(sample) && !scalar(value)) value = paragraphs('Россия в импорте страны');
    if (name === 'exp_ru_title' && /Россия в экспорте/.test(sample) && !scalar(value)) value = paragraphs('Россия в экспорте страны');
    const digitalValue = value !== undefined && scalar(value) ? digitalMetricValue(element, value, data) : null;
    if (value !== undefined && element.text) {
      const plain = scalar(value);
      if (plain && !selectedProfile && /^(el_losses|inf_mort|beds_per_10000)$/.test(name) && /\//.test(sample)) {
        value = paragraphs(`${plain} / ${sample.split('/').slice(1).join('/').trim()}`);
      } else if (plain && name === 'res' && /мес\./.test(sample)) {
        const number = plain.replace(/\s*мес\.\s*$/u, '').trim();
        const unit = ' мес.';
        const [numberRun, unitRun] = element.text.paragraphs[0].runs;
        if (targetLayout.templateId === 'template_3' && numberRun && unitRun) {
          value = [[number, unit]];
          const [left, , right] = element.text.pad;
          const width = left + right + textWidth(number, numberRun.sz, numberRun.font)
            + textWidth(unit, unitRun.sz, unitRun.font) + 2;
          const [x, y, originalWidth, height] = element.box;
          if (width > originalWidth) local.boxes[id] = [x, y, width, height];
        } else value = paragraphs(number + unit);
      } else if (plain && name === 'tr_b' && /ВВП/.test(sample)) value = paragraphs(`${plain}% ВВП`.replace(/%%/g, '%'));
      else if (digitalValue) value = digitalValue;
      else if (plain && name === 'median_speed_fixed_internet_ookla' && /Мбит/.test(sample)) value = paragraphs(`${plain} Мбит/с`);
      else if (plain && name === 'price_mob_internet' && /долл/.test(sample)) value = paragraphs(`${plain} долл.`);
      else if (plain && !selectedProfile && /_(?:primary|secondary|tertiary)_year$/.test(name) && /АЮС/.test(sample)) {
        const benchmark = sample.split(';').slice(1).join(';').trim();
        value = paragraphs(`${plain}; ${benchmark}`);
      }
      local.text[id] = value;
    }
    const popLegend = name.match(/^pop_legend_(\d+)_(text|icon)$/);
    if (popLegend) {
      const index = Number(popLegend[1]) - 1;
      const entry = charts['p2-pop_chart']?.series?.[index];
      if (!entry || !(entry.values || []).some(Number.isFinite)) local.hidden.push(id);
      else if (popLegend[2] === 'text') {
        local.text[id] = paragraphs(['До 15 лет', '15–59 лет', '60 лет и старше', 'Медианный возраст, лет'][index] || entry.name);
      } else if (entry.color) shapeFills[id] = entry.color;
      continue;
    }
    const legend = name.match(/^(import|export|investors|tourism|food|agro|population_projection)_legend_(\d+)_(text|icon)$/);
    if (legend) {
      const entry = legends[legend[1]][Number(legend[2]) - 1];
      if (!entry) local.hidden.push(id);
      else if (legend[3] === 'text') local.text[id] = paragraphs(entry.text);
      else if (entry.color) shapeFills[id] = entry.color;
      continue;
    }
    if (/^generation_legend_.*_(?:text|icon)$/.test(name)) {
      if (compactGenerationLegend) {
        if (name === 'generation_legend_gas_text') {
          local.text[id] = [generation.flatMap((item, index) => [
            { t: '■', color: item.color || '#112C3F' },
            ` ${generationShortName(item.name)} ${generationShare(item.values?.[0])}${index < generation.length - 1 ? '   ' : ''}`,
          ])];
          result.templateBoxes[id] = [element.box[0], element.box[1], 456, 27.84];
        } else local.hidden.push(id);
        continue;
      }
      const textName = name.replace(/_icon$/, '_text');
      const index = generationSlots.findIndex((entry) => entry.page === page && entry.element.name === textName);
      const entry = generation[index];
      if (!entry) local.hidden.push(id);
      else if (name.endsWith('_text')) local.text[id] = paragraphs(generationShortName(entry.name));
      else if (entry.color) shapeFills[id] = entry.color;
      continue;
    }
    if (element.chart && own(charts, sourceId)) {
      local.charts[id] = completeChart(element, charts[sourceId], source, targetLayout.templateId);
      if (country.code === 'IND' && targetLayout.templateId === 'template_1'
        && name === 'investors_chart' && local.charts[id] && element.chart.legend?.box) {
        // Keep the percentage clear of the legend while retaining its font and width.
        const legend = element.chart.legend.box;
        local.charts[id].legendBox = { ...legend, x: legend.x + 8 / element.box[2] };
      }
      if (name === 'top_com_chart' && resourceRows > 10) {
        local.charts[id].catSize = 5;
        local.charts[id].resourceRowsFont = 5;
      }
      if (name === 'top_com_chart' && resourceColumn) {
        local.charts[id].plot = resourceColumn.plot;
        local.charts[id].plotLayout = true;
        if (denseResources) local.boxes[id] = resourceSlot.box;
      }
    }
    const known = element.referenceMatched || element.canonicalId || element.sourceId;
    const keepLabel = element.referenceStructural || staticName(name) || element.kind === 'line';
    if (element.text && placeholder(sample) && !scalar(value)) local.text[id] = [['']];
    if (!ownTemplate && raw === undefined && element.text && /^infra_resources?(?:_|$)/.test(name)
      && !/^(?:крупные\s+)?месторождения(?:\s+ресурсов)?\s*$/iu.test(sample.trim())) {
      local.text[id] = [['']];
    }
    if (!ownTemplate && !known && !own(local.text, id)) {
      if (element.kind === 'table' && !own(local.tables, id)) local.tables[id] = blankNewTable(element);
      else if (element.kind === 'chart' && !own(local.charts, id)) local.charts[id] = null;
      else if (element.text && !keepLabel) local.text[id] = [['']];
      else if ((element.kind === 'image' && !element.referenceStructural && !own(local.images, id)) || /(?:resource_.*_marker|ethnic_groups_legend|outbound_arrivals)/.test(name)) local.hidden.push(id);
    }
    if (!ownTemplate && element.text && !own(local.text, id) && /Ган[аы]|Гане|Гану/iu.test(sample)) {
      local.text[id] = paragraphs(sample
        .replace(/Гана(?=\s*\/)/gu, country.name)
        .replace(/Ганы/gu, 'страны')
        .replace(/Гане/gu, 'стране')
        .replace(/Гану/gu, 'страну')
        .replace(/Гана/gu, country.name));
    }
    if (selectedProfile) {
      // Образец Ганы не служит источником данных для нового набора стран.
      const worldLegend = worldGDP && /^gdp_legend_africa_(?:text|icon)$/.test(name);
      const benchmark = /africa|saharan|benchmark/.test(name) && !isDigitalBenchmark(name, data);
      const foodWorldSlot = worldFood && name === 'food_africa_total';
      if (!worldLegend && !foodWorldSlot && !educationWorldSlot && (benchmark || (element.text && regionalBenchmark.test(sample)
        && (!scalar(value) || regionalBenchmark.test(scalar(value)))))) {
        if (element.text) local.text[id] = [['']];
        else local.hidden.push(id);
      }
      if (element.text && !own(local.text, id) && !neutralLabel(element, name, sample)) local.text[id] = [['']];
      if (element.text && /Ган[аы]|Гане|Гану/iu.test(sample) && value === undefined) local.text[id] = [['']];
      if (name === 'sources_explanation') local.text[id] = paragraphs(`Место среди ${data.rankTotal || countryList.length} стран выбранной группы`);
      if (name === 'TextBox 3454') local.text[id] = paragraphs('Потери в электросетях, %');
      if (name === 'food_title') local.text[id] = paragraphs('Продовольствие и вода');
      if (name === 'water_title' && !scalar(value).trim()) local.text[id] = paragraphs('Доступ к воде');
      if (neutralTitles[name] && !scalar(value)) local.text[id] = paragraphs(neutralTitles[name]);
      if (targetLayout.templateId === 'template_1' && page === 1) {
        const groupPath = element.groupPath || [];
        const isDetailCaption = /^(?:ports|airports)_title$/.test(name);
        const detail = scalar(local.text[id] ?? value).trim();
        if (isDetailCaption && (!detail || detail === neutralTitles[name])) local.hidden.push(id);
        const hasRoadLengths = [1, 2, 3, 4].some(index =>
          scalar(source[`p2-roads_km_${index}`] ?? data[`roads_km_${index}`]).trim());
        if (groupPath.includes('roads') && (element.kind === 'line' || name === 'TextBox 3591')
          && !hasChartData(charts['p2-roads_chart']) && !hasRoadLengths) local.hidden.push(id);
        if (groupPath.includes('rails') && ['TextBox 3598', 'TextBox 3626'].includes(name)
          && !hasChartData(charts[name === 'TextBox 3598' ? 'p2-rail_usage_chart' : 'p2-rail_status_chart'])) {
          local.hidden.push(id);
        }
      }
      if (!generation.length && targetLayout.templateId === 'template_1' && name === 'generation_title') {
        local.text[id] = paragraphs('Нет данных о структуре генерации');
      }
      if (!generation.length && targetLayout.templateId === 'template_2' && name === 'generation_source') {
        local.text[id] = paragraphs('Нет исходных данных о структуре генерации для выбранной страны.');
      }
      if (name === 'TextBox 3467') local.text[id] = paragraphs(usable(data.el_access_year) ? `${data.el_access_year} г.` : '');
      if (name === 'el_access_year' && !usable(data.el_access_year)) local.text[id] = [['']];
      if (name === 'TextBox 3391' && !hasChartData(charts['p1-gdp_structure_treemap'])) {
        local.text[id] = [['']];
        local.hidden.push(id);
      }
      if (currentEconomy && name === 'TextBox 3391') {
        local.text[id] = [['']];
        local.hidden.push(id);
      }
      if (currentEconomy && /^gdp_str_(?:source|year)$/.test(name) && !own(source, sourceId)) local.text[id] = [['']];
      const debtLegend = /^debt_(?:legend_rect|caption|source)$/.test(name)
        || (name === 'debt_rect' && element.box[2] <= 12 && element.box[3] <= 12);
      const suppliedDebtText = hasExternalDebtRecord(data) && /^(?:debt_caption|debt_source)$/.test(name);
      if (debtLegend && !suppliedDebtText && !hasChartData(charts['p1-debt_treemap'])) {
        if (element.text) local.text[id] = [['']];
        local.hidden.push(id);
      }
      if (/^gdp_str_(?:source|year)$/.test(name) && !hasChartData(charts['p1-gdp_structure_treemap'])) local.text[id] = [['']];
      if (name === 'gdp_source' && hasChartData(charts['p1-gdp_chart']) && raw === undefined) {
        const organizations = (charts['p1-gdp_chart'].series || [])
          .map((series) => gdpForecastInfo(series)?.source || (series.name || '').match(/МВФ|АфБР|АБР/u)?.[0])
          .filter((label) => label && !regionalBenchmark.test(label));
        local.text[id] = authoredGrowthComparison ? element.text.paragraphs
          : paragraphs(`${forecastGDP ? 'Источники' : 'Источник'}: ${[...new Set(organizations)].join('; ')}`);
        if (keepTemplateFonts && !authoredGrowthComparison) local.boxes[id] = element.box;
      }
      if (element.kind === 'chart' && !own(local.charts, id) && !own(charts, sourceId)) local.charts[id] = null;
      if (element.kind === 'table' && !own(local.tables, id) && !own(canonical.tables, sourceId)) local.tables[id] = blankNewTable(element);
      if (element.kind === 'image' && !element.referenceStructural && !/^footer_/.test(name)
        && !own(local.images, id) && !own(result.images, sourceId)) local.hidden.push(id);
    }
    if (selectedProfile && targetLayout.templateId === 'template_1' && element.text) {
      if (name === 'sources_metrics' && !scalar(value).trim()) {
        const year = data.fert_rate_year || data.fert_year;
        local.text[id] = paragraphs(Number.isInteger(year)
          ? sample.replace(/(СКР – )\d{4}/u, (_, label) => label + year)
          : sample.replace(/, СКР – \d{4} г\./u, ''));
      }
      if (name === 'map_source' && canonical.images?.['p2-infra_map'] && !scalar(value).trim()) {
        local.text[id] = element.text.paragraphs;
      }
    }
    if (targetLayout.templateId === 'template_3' && element.text && !digitalValue) {
      const replacement = template3Text(country, element, {
        source, charts, currentValue: local.text[id] ?? value, forPowerPoint: keepTemplateFonts,
        newEducationHealth: newEducationHealth && page === 1,
      });
      if (replacement !== undefined) local.text[id] = replacement;
      if (newEducationHealth && page === 1 && /^(?:school_enrollment_(?:primary|secondary|tertiary)(?:_caption)?|gov_exp_on_edu_%_gdp(?:_caption)?|(?:primary|secondary|tertiary|gov)_(?:world_year|sub_saharan_africa)|(?:h_spend_sh_gdp|out_pocket_exp|basic_sanit|inf_mort)(?:_caption)?|(?:h_life_exp|inf_mort_5)_(?:value|caption)|(?:h_life|inf_mort)_world_(?:year_)?reference|(?:h_spend_sh_gdp|out_pocket_exp|basic_sanit)_world(?:_year)?|inf_mort_5_benchmark_(?:value|year)|(?:education|health)_world_legend|edu_explanation|(?:edu|health)_source)$/.test(name)) {
        result.templateTextStyles[id] = {
          pad: element.text.pad, wrap: element.text.wrap, anchor: element.text.anchor, preserveSize: true,
        };
      }
      if (name === 'el_access' && scalar(local.text[id] ?? value).trim()) {
        const [x, y, width, height] = element.box;
        const [left = 0, , right = 0] = element.text.pad || [];
        const needed = Math.ceil(measureTemplateTextWidth(element, local.text[id] ?? value)) + left + right + 4;
        local.boxes[id] = [x, y, Math.max(width, needed), height];
      }

      if (page === 3 && /^(?:ru_trade_share(?:_caption|_rank)?|ru_import_(?:share(?:_rank)?|year)|ru_export_(?:share(?:_year|_rank)?|rank_share)|good_from_russia(?:_rank)?)$/u.test(name)) {
        local.boxes[id] = element.box;
        result.templateTextStyles[id] = {
          pad: element.text.pad, wrap: element.text.wrap, anchor: element.text.anchor, preserveSize: true,
        };
        const shareRank = {
          ru_trade_share_rank: 'ru_trade_share',
          ru_import_share_rank: 'ru_import_share',
          ru_export_share_rank: 'ru_export_share',
          good_from_russia_rank: 'ru_export_rank_share',
        }[name];
        if (name === 'ru_trade_share' && scalar(replacement).trim()) {
          const [x, y, width, height] = element.box;
          const [left = 0, , right = 0] = element.text.pad || [];
          const needed = Math.ceil(measureTemplateTextWidth(element, replacement)) + left + right + 4;
          local.boxes[id] = [x, y, Math.max(width, needed), height];
        }
        if (shareRank && scalar(replacement).trim()) {
          const share = entries.find(entry => entry.page === page && entry.element.name === shareRank)?.element;
          if (share) {
            const [x, y, width, height] = element.box;
            const amount = template3Text(country, share, { source, charts });
            const amountRight = share.box[0] + (share.text.pad?.[0] || 0) + measureTemplateTextWidth(share, amount);
            local.boxes[id] = [Math.max(x, Math.ceil(amountRight + 5 - (element.text.pad?.[0] || 0))), y, width, height];
          }
        }

      }
      if (page === 3 && name === 'good_from_russia' && scalar(replacement).trim()
        && fitTemplateText(element, replacement).scale < 1) {
        const panel = entries.find(entry => entry.page === page && entry.element.name === 'russia_rect')?.element;
        if (panel) {
          const [x, y, width, height] = element.box;
          const box = [x, y, width, Math.max(height, panel.box[1] + panel.box[3] - y - 6)];
          local.boxes[id] = box;
          local.text[id] = fitTemplateText({ ...element, box }, replacement).paragraphs;
        }
      }

      if (name === 'infra_source' && scalar(replacement).trim() !== sample.trim()) {
        const panel = entries.find(entry => entry.page === page && entry.element.name === 'infra_rect')?.element;
        if (panel) {
          const [x, y, width, height] = element.box;
          const right = panel.box[0] + panel.box[2] - 8;
          local.boxes[id] = [x, y, Math.max(width, right - x), height];
        }
      }
      if (name === 'gdp_str_year' && replacement) {
        const [x, y, width, height] = element.box;
        const [left = 0, , right = 0] = element.text.pad || [];
        const needed = Math.ceil(measureTemplateTextWidth(element, replacement)) + left + right + 1;
        if (needed > width) local.boxes[id] = [x, y, needed, height];
      }
      if (name === 'enrollment_title') {
        const [x, y, width, height] = element.box;
        local.boxes[id] = [x, y - 5, width, height];
      }
      if (name === 'investors_total') {
        result.templateTextStyles[id] = { pad: element.text.pad, wrap: false, anchor: element.text.anchor, preserveSize: true };
      }
      if (/^(?:imp|exp)_tot_\d+$/u.test(name) && scalar(replacement).trim()) {
        const panel = entries.find(entry => entry.page === page && entry.element.name === 'trade_rect')?.element;
        if (panel) {
          const [x, y, width, height] = element.box;
          const right = panel.box[0] + panel.box[2] - 8;
          local.boxes[id] = [x, y, Math.max(width, right - x), height];
        }
      }
    }
    if (targetLayout.templateId === 'template_3' && page === 3 && element.text) {
      const tourism = template3TourismText(country, element, charts);
      if (tourism === null) local.hidden.push(id);
      else if (tourism !== undefined) {
        local.text[id] = tourism;
        if (name === 'tourism_ru_arrivals_growth_value') {
          const amount = entries.find(entry => entry.page === page && entry.element.name === 'tourism_ru_arrivals_value')?.element;
          if (amount) {
            const runs = amount.text.paragraphs[0].runs;
            const value = template3TourismText(country, amount, charts)?.[0] || [];
            const width = value.reduce((sum, part, index) => sum + textWidth(part, runs[index].sz, runs[index].font), 0);
            const right = amount.box[0] + amount.text.pad[0] + width;
            const [x, y, boxWidth, height] = element.box;
            const left = Math.max(x, right + 6 - element.text.pad[0]);
            if (left > x) local.boxes[id] = [left, y, boxWidth, height];
          }
        }
        result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
          wrap: element.text.wrap, preserveSize: true };
      }
    }
    if (populationPanel && page === 1 && /^(?:urb_title|urb_2025|urb_year)$/.test(name)) {
      if (!hasUrbanization) local.hidden.push(id);
      else {
        local.text[id] = name === 'urb_2025'
          ? paragraphs(urbanPercent.toLocaleString('ru-RU', { maximumFractionDigits: 0 }) + '%')
          : element.text.paragraphs;
        const [x, y, width, height] = element.box;
        if (urbanShiftX || urbanShiftY) local.boxes[id] = [x + urbanShiftX, y + urbanShiftY, width, height];
        result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
          wrap: element.text.wrap, preserveSize: true };
      }
    }
    if (populationPanel && page === 1 && (name === 'pop' || name === 'pop_2050')) {
      const forecast = name === 'pop_2050';
      const [x, y, width, height] = element.box;
      local.text[id] = paragraphs(forecast ? population2050 : population2025);
      local.boxes[id] = [x + (forecast ? populationShift : 0), y,
        Math.max(width, forecast ? forecastWidth : earlierWidth), height];
      result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
        wrap: false, preserveSize: true };
    }
    if (populationPanel && page === 1 && name === 'arrow') {
      local.boxes[id] = [element.box[0] + populationShift, ...element.box.slice(1)];
    }
    if (populationPanel && page === 1 && ['Годы прогноза', 'Единица населения', 'pop_source', 'pop_projection_note'].includes(name)) {
      local.text[id] = element.text.paragraphs;
      if (name === 'Годы прогноза') {
        const font = element.text.paragraphs[0].runs[0].sz;
        const extra = ' '.repeat(Math.round(populationShift / textWidth(' ', font)));
        const fertilityYears = element.nameIndex === 2;
        const actualYear = String(data.population_fert_rate_year ?? data.fert_rate_year ?? '');
        const shownYear = fertility.fert_rate && /^(?:19|20)\d{2}$/u.test(actualYear) ? actualYear : '';
        local.text[id] = element.text.paragraphs.map((paragraph, paragraphIndex) => {
          const space = paragraph.runs.findIndex(run => / +/u.test(run.t));
          return { ...paragraph, runs: paragraph.runs.map((run, i) => {
            if (fertilityYears && paragraphIndex === 0 && i < 2) {
              return { ...run, t: i === 0 ? shownYear.slice(0, 3) : shownYear.slice(3) };
            }
            return i === space ? { ...run, t: extra + run.t } : run;
          }) };
        });
        if (populationShift > 0) {
          local.boxes[id] = [element.box[0], element.box[1], element.box[2] + populationShift, element.box[3]];
        }
      }
      result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
        wrap: element.text.wrap, preserveSize: true };
    }
    if (populationPanel && page === 1 && own(fertility, name)) {
      if (!fertility[name]) local.hidden.push(id);
      else {
        local.text[id] = paragraphs(fertility[name]);
        if (name === 'tfr_2050') local.boxes[id] = [element.box[0] + populationShift, ...element.box.slice(1)];
        result.templateTextStyles[id] = { pad: element.text.pad, anchor: element.text.anchor,
          wrap: false, preserveSize: true };
      }
    }
    if (populationPanel && page === 1 && name === 'Определение СКР') {
      if (fertility.fert_rate || fertility.tfr_2050) local.text[id] = element.text.paragraphs;
      else local.hidden.push(id);
    }
    if (populationPanel && page === 1 && name === 'population_projection_arrow') {
      if (fertility.fert_rate && fertility.tfr_2050) {
        local.boxes[id] = [element.box[0] + populationShift, ...element.box.slice(1)];
      } else local.hidden.push(id);
    }
  }
  if (newEducationHealth) {
    const page = setPage(1);
    const elements = targetLayout.sheets.find((sheet) => sheet.index === 1).elements;
    const benchmarks = [
      { names: ['h_spend_sh_gdp', 'h_spend_sh_gdp_world', 'h_spend_sh_gdp_world_year'], gap: 3, yearGap: 0 },
      { names: ['basic_sanit', 'basic_sanit_world', 'basic_sanit_world_year'], gap: 3, yearGap: 0 },
    ];
    if (educationWorld) {
      benchmarks.push({ names: ['school_enrollment_tertiary', 'tertiary_sub_saharan_africa', 'tertiary_world_year'],
        gap: 10, yearGap: 8 });
    }
    for (const { names, gap, yearGap } of benchmarks) {
      const [metric, world, worldYear] = names.map(name => elements.find(element => element.name === name));
      const metricValue = page.text[metric?.id];
      const worldValue = page.text[world?.id];
      if (!metric?.text || !world?.text || !worldYear?.text || !scalar(metricValue).trim() || !scalar(worldValue).trim()) continue;
      const textLeft = element => element.box[0] + (element.text.pad?.[0] || 0);
      const metricRight = textLeft(metric) + measureTemplateTextWidth(metric, metricValue);
      const worldShift = Math.max(0, Math.ceil(metricRight + gap - textLeft(world)));
      const worldRight = textLeft(world) + worldShift + measureTemplateTextWidth(world, worldValue);
      const yearShift = Math.max(worldShift, Math.ceil(worldRight + yearGap - textLeft(worldYear)));
      for (const [element, shift] of [[world, worldShift], [worldYear, yearShift]]) {
        if (shift) page.boxes[element.id] = [element.box[0] + shift, ...element.box.slice(1)];
      }
    }
  }
  if (selectedProfile) {
    for (const spec of targetLayout.manualTreemaps || []) {
      if (!hasChartData(charts[spec.id])) setPage(spec.page).hidden.push(...(spec.targetIds || []));
    }
  }
  if (targetLayout.templateId === 'template_3') {
    const digitalSheet = targetLayout.sheets.find(sheet => sheet.index === 2);
    if (digitalSheet) {
      const local = setPage(digitalSheet.index);
      Object.assign(local.boxes, datacenterRankPositions(digitalSheet.elements, local.text, local.boxes));
    }
    for (const { element, page } of entries) {
      const local = setPage(page);
      if (own(local.charts, element.id)) {
        local.charts[element.id] = template3ChartStyle(element, local.charts[element.id], { keepTemplateFonts });
        if (keepTemplateFonts && local.charts[element.id]) {
          local.charts[element.id] = { ...local.charts[element.id], legendSize: undefined, keepTemplateFonts: true };
        }
      }
    }
  }
  for (const { element, page } of entries) {
    const local = setPage(page);
    if (!own(local.charts, element.id)) continue;
    const waterTitle = targetLayout.templateId === 'template_3' && element.name === 'food_chart'
      ? entries.find(entry => entry.page === page && entry.element.name === 'water_title')?.element : null;
    const foodLegendRight = waterTitle ? waterTitle.box[0] - 4 : undefined;
    local.charts[element.id] = nativeChartReadability(element, local.charts[element.id], { foodLegendRight, templateId: targetLayout.templateId });
  }
  for (const { element, page } of entries.filter(entry => /^(import|export)_chart$/.test(entry.element.name))) {
    const local = setPage(page);
    const chart = local.charts[element.id];
    const plot = element.chart?.plot;
    if (!chart || !['template_1', 'template_3'].includes(targetLayout.templateId)) continue;
    const [x, y, width, height] = element.box;
    const sheet = entries.filter(entry => entry.page === page).map(entry => entry.element);
    const side = element.name.split('_')[0];
    const sums = sheet.filter(item => new RegExp(`^sum_\\d+_${side.slice(0, 3)}$`).test(item.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    const units = sheet.filter(item => item.name === 'TextBox 1' && /млрд долл\./u.test(textOf(item)));
    const unit = sheet.find(item => item.name === `${side}_totals_unit`)
      || units.sort((a, b) => Math.abs(a.box[1] - y) - Math.abs(b.box[1] - y))[0];
    const legend = element.chart?.legend;
    if (targetLayout.templateId === 'template_3' && sums.length && chart.series.length === sums.length
      && unit && legend?.box && legend.font?.sz) {
      const unitBox = local.boxes[unit.id] || unit.box;
      let rowTop = unitBox[1];
      const fontSize = legend.font.sz;
      const widths = chart.series.map(({ name }) => forPowerPoint
        ? arialTextWidth(name, fontSize) : textWidth(name, fontSize));
      const textTotal = widths.reduce((total, w) => total + w, 0);
      let left = x + width * legend.box.x;
      let advances;
      if (forPowerPoint) {
        const box = legend.box;
        const legendTop = y + box.y * height + 4;
        chart.legendBox = { ...box, y: (legendTop - y) / height };
        chart.authoredLegendBoxAdjusted = true;
        // Встроенная легенда PowerPoint распределяет свободную ширину между пунктами и по краям.
        const gap = Math.max(0, (width * box.w + fontSize - textTotal) / (widths.length + 1));
        left = x + width * box.x - fontSize * 1.16 + gap;
        advances = widths.map(w => w + gap);
        rowTop = Math.max(rowTop, legendTop + box.h * height / 2 + fontSize * .1 + 2);
        local.boxes[unit.id] = [unitBox[0], rowTop, ...unitBox.slice(2)];
      } else {
        const legendHeight = fontSize * 1.25;
        const extra = Math.max(fontSize * .7 + 4, (width * legend.box.w - textTotal) / widths.length);
        advances = widths.map(w => w + extra);
        const placedWidth = textTotal + extra * widths.length;
        chart.legendBox = { ...legend.box, y: (rowTop - legendHeight - 2 - y) / height,
          w: placedWidth / width, h: legendHeight / height };
        chart.legendColumnWidths = advances.map(w => w / placedWidth);
        chart.legendPpt = { mode: 'row' };
      }
      sums.forEach((element, index) => {
        local.boxes[element.id] = [left, rowTop, element.box[2], element.box[3]];
        result.templateTextStyles[element.id] = { pad: [0, 0, 0, 0], wrap: false,
          anchor: 'flex-start', preserveSize: true };
        left += advances[index];
      });
    }
    if (forPowerPoint || !plot?.x) continue;
    const panel = sheet.find(item => item.name === 'trade_rect');
    chart.categoryLabelInset = Math.max(0, (panel?.box[0] ?? x) - x) + 4;
    const newTotals = new RegExp(`^${side.slice(0, 3)}_tot_\\d+$`);
    const oldTotals = new RegExp(`^${side}_total(?:_row\\d+)?$`);
    const totals = sheet.filter(item => newTotals.test(item.name) || oldTotals.test(item.name))
      .sort((a, b) => a.box[1] - b.box[1]);
    if (!totals.length || !panel) continue;
    const firstTotalX = totals[0].box[0];
    const ticks = sheet.filter(item => item.kind === 'line' && item.box[3] < .5 && item.box[2] <= 15
      && item.box[0] >= firstTotalX - 12 && item.box[0] <= firstTotalX + 4 && item.box[1] >= y && item.box[1] <= y + height)
      .sort((a, b) => a.box[1] - b.box[1]);
    const totalsWithoutTicks = newTotals.test(totals[0].name);
    const alignRows = chart.categories?.length === totals.length && (totalsWithoutTicks || ticks.length === totals.length);
    const left = Math.max(firstTotalX, ...ticks.map(item => item.box[0] + item.box[2] + 3));
    const right = panel.box[0] + panel.box[2] - 4;
    const widenTotals = targetLayout.templateId === 'template_3' && ticks.length && left < right
      && chart.categories?.some(label => /^\d{2,6}\s+\S+/u.test(String(label)));
    totals.forEach((total, index) => {
      const [totalX, totalY, totalWidth, totalHeight] = local.boxes[total.id] || total.box;
      const rowCenter = y + height * (plot.y + plot.h * (index + .5) / totals.length);
      if (alignRows || widenTotals) local.boxes[total.id] = [widenTotals ? left : totalX,
        alignRows ? rowCenter - totalHeight / 2 : totalY, widenTotals ? right - left : totalWidth, totalHeight];
      if (alignRows && !totalsWithoutTicks) {
        const tick = ticks[index];
        const [tickX, , tickWidth, tickHeight] = local.boxes[tick.id] || tick.box;
        local.boxes[tick.id] = [tickX, rowCenter - tickHeight / 2, tickWidth, tickHeight];
      }
      if (widenTotals) result.templateTextStyles[total.id] = { pad: [0, 0, 0, 0], wrap: false,
        anchor: total.text.anchor || 'center', preserveSize: true };
    });
  }
  for (const { element, page } of entries.filter(entry => entry.element.name === 'food_chart')) {
    const local = setPage(page);
    const supplied = local.charts[element.id];
    if (!hasChartData(supplied)) continue;
    const chart = { ...supplied };
    if (['template_1', 'template_3'].includes(targetLayout.templateId)) {
      chart.valUnit = 1000;
      if (chart.legendBox && element.box[3] > 0) {
        const y = Math.max(0, chart.legendBox.y - 4 / element.box[3]);
        if (y < chart.legendBox.y) {
          chart.legendBox = { ...chart.legendBox, y };
          chart.authoredLegendBoxAdjusted = true;
        }
      }
    }
    local.charts[element.id] = chart;
    const slots = entries.filter(entry => entry.page === page && /^food_(?:world|country|africa)_total$/.test(entry.element.name))
      .map(entry => entry.element);
    const plot = chart.plot || element.chart?.plot;
    const legendLeft = chart.legendBox?.x;
    const available = Number.isFinite(legendLeft) && plot ? legendLeft - plot.x - .025 : 0;
    const plotted = available > 0 && available < plot.w ? { ...chart, plot: { ...plot, w: available } } : chart;
    const placement = foodTotalPositions(element.chart, plotted, element.box, slots);
    if (placement.plot) {
      Object.assign(local.boxes, placement.boxes);
      local.charts[element.id] = { ...chart, plot: placement.plot, plotLayout: true };
    }
  }
  if (nativeTemplate1) {
    const header = setPage(1);
    const headerSlots = entries.filter(entry => entry.page === 1).map(entry => entry.element);
    const title = headerSlots.find(element => element.name === 'title');
    const review = headerSlots.find(element => element.name === 'description');
    const heading = headerSlots.find(element => element.name === 'politics_territory_title');
    const facts = headerSlots.find(element => element.name === 'gdp_ppp');
    if (title && review && heading && facts && scalar(header.text[title.id]).trim()
      && scalar(header.text[review.id]).trim()) {
      const [titleX, titleY, titleWidth] = title.box;
      const [reviewX, reviewY, reviewWidth] = review.box;
      const width = Math.max(titleWidth, facts.box[0] - titleX - 8);
      const titleHeight = authoredHeaderHeight(title, header.text[title.id], width);
      const titleBottom = titleY + titleHeight;
      const reviewBottom = heading.box[1] - 3;
      const reviewHeight = authoredHeaderHeight(review, header.text[review.id], reviewWidth);
      const reviewTop = Math.max(titleBottom, Math.min(reviewY, reviewBottom - reviewHeight));
      header.boxes[title.id] = [titleX, titleY, width, titleHeight];
      const reviewBox = [reviewX, reviewTop, reviewWidth, Math.max(1, reviewBottom - reviewTop)];
      header.boxes[review.id] = reviewBox;
    }
    const numericSlot = /^(?:gdp_n|gdp_ppp|gdp_pc_ppp|sur|fert|pop|roads_km_[1-4]|el_access|el_losses|beds_per_10000|inf_mort|gov_exp_on_edu_%_gdp|tour_dir_(?:empl|gdp))$/;
    for (const { element, page } of entries) {
      if (!element.text) continue;
      const local = setPage(page);
      const value = local.text[element.id];
      if (!scalar(value).trim()) continue;
      const rankName = element.name === 'el_access' ? 'el_rank' : element.name + '_rank';
      const rank = entries.find(entry => entry.page === page && entry.element.name === rankName)?.element;
      if (!numericSlot.test(element.name) && !rank) continue;
      const box = local.boxes[element.id] || result.templateBoxes[element.id] || element.box;
      const [x, y, width, height] = box;
      const [left, , right] = element.text.pad || [];
      const numberWidth = authoredSingleLineWidth(element, value);
      const need = numberWidth + (left || 0) + (right || 0);
      if (need > width) local.boxes[element.id] = [x, y, need, height];
      if (rank && scalar(local.text[rank.id]).trim()) {
        const [rankX, rankY, rankWidth, rankHeight] = local.boxes[rank.id] || rank.box;
        const [rankLeft, , rankRight] = rank.text.pad || [];
        const newX = Math.max(rankX, x + (left || 0) + numberWidth + 4 - (rankLeft || 0));
        const newWidth = Math.max(rankWidth, authoredSingleLineWidth(rank, local.text[rank.id])
          + (rankLeft || 0) + (rankRight || 0));
        if (newX !== rankX || newWidth !== rankWidth) local.boxes[rank.id] = [newX, rankY, newWidth, rankHeight];
      }
    }
  }
  const gdpCards = targetLayout.templateId === 'template_3'
    ? entries.filter(({ element }) => element.gdpCard) : [];
  if (gdpCards.length) {
    placeGdpCards(new Map(gdpCards.map(({ element }) => [element.name, element])), setPage(gdpCards[0].page));
  }
  const authoredTradeTitles = targetLayout.templateId === 'template_3'
    && entries.some(({ element }) => element.name === 'import_title');
  const briefTitle = targetLayout.templateId === 'template_3' ? scalar(source['p1-brief_title']).trim() : '';
  for (const { element, page } of entries) {
    const local = setPage(page);
    if (element.text && own(local.text, element.id)) {
      if (targetLayout.templateId === 'template_3' && element.name === 'food_info') {
        const caption = entries.find(entry => entry.page === page && entry.element.name === 'food_caption')?.element;
        if (caption) {
          const value = scalar(local.text[element.id]);
          const split = value.match(/^(Калорийность рациона),\s*(ккал на человека в сутки.*)$/u);
          local.text[element.id] = split ? [[split[1]]] : local.text[element.id];
          local.text[caption.id] = split ? [[split[2]]] : [['']];
          for (const target of [element, caption]) {
            local.boxes[target.id] = [...target.box];
            result.templateTextStyles[target.id] = { pad: target.text.pad,
              anchor: target.text.anchor, wrap: target.text.wrap, preserveSize: true };
          }
          continue;
        }
        const heading = scalar(local.text[element.id]).match(/^(Калорийность рациона),\s*(ккал на человека в сутки.*)$/u);
        if (heading) {
          const chart = entries.find(entry => entry.page === page && entry.element.name === 'food_chart')?.element;
          const [x, y, width, height] = element.box;
          const [left, , right] = element.text.pad;
          local.boxes[element.id] = [x, y, width, chart ? chart.box[1] - y : height];
          local.text[element.id] = [[heading[1]], [{ t: heading[2], sz: 10.67, b: false }]];
          result.templateTextStyles[element.id] = {
            pad: [left, 2, right, 0], anchor: element.text.anchor, wrap: false, preserveSize: true,
          };
          continue;
        }
      }
      if (authoredTradeTitles && /^(?:import_title|export_title)$/.test(element.name)) {
        const value = local.text[element.id];
        const [x, y, width, height] = element.box;
        const fitsOnOneLine = (room) => fitTemplateText(
          { ...element, box: [x, y, room, height + 24] }, value
        ).scale === 1;
        const panel = entries.find(entry => entry.page === page && entry.element.name === 'trade_rect')?.element;
        let wrap = element.text.wrap;
        if (panel && !fitsOnOneLine(width)) {
          const available = Math.max(width, panel.box[0] + panel.box[2] - 8 - x);
          wrap = !fitsOnOneLine(available);
          const paragraph = element.text.paragraphs[0];
          const lineHeight = wrap ? Math.ceil(paragraph.runs[0].sz * (paragraph.lineSpacing || 1.2)) : 0;
          const moveUp = wrap && keepTemplateFonts && element.name === 'export_title'
            && local.charts['p1-export_chart']?.authoredLegendBoxAdjusted;
          local.boxes[element.id] = [x, moveUp ? y - lineHeight : y, available, height + lineHeight + (wrap ? 2 : 0)];
          const captionName = element.name.replace(/_title$/, '_caption');
          const caption = entries.find(entry => entry.page === page && entry.element.name === captionName
            && entry.element.box[0] >= x - 2)?.element;
          if (wrap && caption && !moveUp) {
            const [left, top, captionWidth, captionHeight] = caption.box;
            local.boxes[caption.id] = [left, top + lineHeight, captionWidth, captionHeight];
          }
        }
        local.text[element.id] = withoutSizing(value);
        result.templateTextStyles[element.id] = {
          pad: element.text.pad, anchor: element.text.anchor, wrap, preserveSize: true,
        };
        continue;
      }
      if (targetLayout.templateId === 'template_3' && /^(?:import_info|export_title)$/.test(element.name)) {
        const current = local.text[element.id];
        const style = { pad: element.text.pad, anchor: element.text.anchor, wrap: false, preserveSize: true };
        const measure = (box) => fitTemplateText(
          { ...element, box: [...box.slice(0, 3), box[3] * 2], text: { ...element.text, ...style } }, current
        );
        if (measure(element.box).scale < 1) {
          const panel = entries.find(entry => entry.page === page && entry.element.name === 'trade_rect')?.element;
          if (panel) {
            const [x, y, width, height] = element.box;
            const right = panel.box[0] + panel.box[2] - 8;
            const box = [x, y, Math.max(width, right - x), height];
            local.boxes[element.id] = box;
            local.text[element.id] = measure(box).paragraphs;
          }
        }
        result.templateTextStyles[element.id] = style;
        continue;
      }
      if (targetLayout.templateId === 'template_3' && selectedProfile && element.name === 'pol_text'
        && scalar(local.text[element.id]).trim()) {
        const value = local.text[element.id];
        const original = fitTemplateText(element, value);
        if (original.scale >= 1) {
          local.text[element.id] = withoutSizing(value);
        } else {
          const citation = entries.find(entry => entry.page === page && entry.element.name === 'pol_source')?.element;
          const [x, y, width, height] = element.box;
          const available = citation ? citation.box[1] - y - 4 : height;
          const box = [x, y, width, Math.max(height, available)];
          const pad = [...element.text.pad.slice(0, 3), 0];
          local.boxes[element.id] = box;
          result.templateTextStyles[element.id] = {
            pad, wrap: element.text.wrap, anchor: element.text.anchor, preserveSize: true,
          };
          const fitted = fitTemplateText({ ...element, box, text: { ...element.text, pad } }, value);
          local.text[element.id] = fitted.scale < 1 ? fitted.paragraphs : withoutSizing(value);
        }
        continue;
      }
      const agenda = targetLayout.templateId === 'template_3' && element.name.match(/^news_(internal|international)_[1-5]$/u);
      if (agenda && scalar(local.text[element.id]).trim()) {
        const text = local.text[element.id];
        const original = fitTemplateText(element, text);
        if (original.scale < 1) {
          const panelName = agenda[1] === 'internal' ? 'domestic_agenda_rect' : 'international_agenda_rect';
          const panel = entries.find(entry => entry.page === page && entry.element.name === panelName)?.element;
          if (panel) {
            const [x, y, width, height] = element.box;
            const [, top, , panelHeight] = panel.box;
            const box = [x, y, width, Math.max(height, top + panelHeight - y - 7)];
            local.boxes[element.id] = box;
            local.text[element.id] = fitTemplateText({ ...element, box }, text).paragraphs;
          }
        }
        continue;
      }
      if (selectedProfile && element.name === 'inv_pr_list' && scalar(local.text[element.id]).trim()) {
        const original = element.text.paragraphs[0];
        const text = { ...element.text, paragraphs: element.text.paragraphs.map(paragraph => ({
          ...paragraph, runs: paragraph.runs?.length ? paragraph.runs : original.runs,
        })) };
        const values = local.text[element.id];
        let box = element.box;
        let fitted = fitTemplateText({ ...element, text }, values);
        if (fitted.scale < 1) {
          const compact = targetLayout.templateId === 'template_3';
          const panelName = compact ? 'inv_pr_rect' : 'investment_rect';
          const panel = entries.find(entry => entry.page === page && entry.element.name === panelName)?.element;
          const comment = entries.find(entry => entry.page === page && entry.element.name === 'investment_comment')?.element;
          if (panel) {
            const [x, y, width, height] = box;
            const [left, top, panelWidth, panelHeight] = panel.box;
            box = [x, y, width, Math.max(height, top + panelHeight - y - 8)];
            fitted = fitTemplateText({ ...element, text, box }, values);
            if (fitted.scale < 1 && (compact || !scalar(local.text[comment?.id]).trim())) {
              box[2] = Math.max(width, left + panelWidth - x - 8);
              fitted = fitTemplateText({ ...element, text, box }, values);
            }
            local.boxes[element.id] = box;
          }
        }
        local.text[element.id] = (nativeTemplate1 ? withoutSizing(fitted.paragraphs) : fitted.paragraphs).map((paragraph, index) => ({
          ...paragraph, bullet: text.paragraphs[Math.min(index, text.paragraphs.length - 1)].bullet,
          ...(nativeTemplate1 ? { spaceAfter: text.paragraphs[Math.min(index, text.paragraphs.length - 1)].spaceAfter } : {}),
        }));
        result.templateTextStyles[element.id] = { pad: text.pad, anchor: text.anchor,
          wrap: text.wrap, preserveSize: true };
        continue;
      }
      if (element.name === 'pr_ru_list' && ['template_1', 'template_3'].includes(targetLayout.templateId)
        && scalar(source[element.id]).trim()) {
        const text = local.text[element.id];
        let box = result.templateBoxes[element.id] || element.box;
        if (targetLayout.templateId === 'template_1' && fitTemplateText({ ...element, box }, text).scale < 1) {
          const history = entries.find(entry => entry.page === page && entry.element.name === 'ru_history_text')?.element;
          const panel = entries.find(entry => entry.page === page && entry.element.name === 'russia_rect')?.element;
          if (panel && !(history && scalar(source[history.id] ?? data.ru_history_text).trim())) {
            const [x, y, width, height] = box;
            const [, top, , panelHeight] = panel.box;
            box = [x, y, width, Math.max(height, top + panelHeight - y - 12)];
            local.boxes[element.id] = box;
          }
        }
        const authored = element.text.paragraphs;
        if (nativeTemplate1 && fitTemplateText({ ...element, box }, text).scale < 1) {
          const panel = entries.find(entry => entry.page === page && entry.element.name === 'russia_rect')?.element;
          if (panel) {
            const [x, y, width, height] = box;
            box = [x, y, Math.max(width, panel.box[0] + panel.box[2] - x - 5), height];
            local.boxes[element.id] = box;
          }
        }
        const fitted = fitTemplateText({ ...element, box }, text);
        const compact = nativeTemplate1 && fitted.scale < 1;
        local.text[element.id] = (nativeTemplate1 ? withoutSizing(fitted.paragraphs) : fitted.paragraphs).map((paragraph, index) => {
          const original = authored[Math.min(index, authored.length - 1)];
          return { ...paragraph, bullet: scalar(paragraph).trim() ? original.bullet : null,
            ...(nativeTemplate1 ? { spaceAfter: compact ? Math.min(original.spaceAfter, 1.5) : original.spaceAfter } : {}) };
        });
        result.templateTextStyles[element.id] = { pad: element.text.pad, anchor: element.text.anchor,
          wrap: element.text.wrap, preserveSize: true, ...(compact ? { projectLineSpacing: .9 } : {}) };
        continue;
      }
      if (targetLayout.templateId === 'template_3' && element.name === 'digital_platforms_source') {
        const table = entries.find(entry => entry.page === page && entry.element.name === 'digital_platforms_table')?.element;
        const [x, y, width, height] = element.box;
        const right = table ? table.box[0] + table.box[2] : x + width;
        const box = [x, y, Math.max(width, right - x), height];
        const value = local.text[element.id];
        const style = { ...element.text, wrap: true };
        let fitted = fitTemplateText({ box, text: style }, value);
        if (fitted.scale < 1 && style.pad) {
          const [left, top, right, bottom] = style.pad;
          style.pad = [left, Math.min(top, 1), right, Math.min(bottom, 1)];
          fitted = fitTemplateText({ box, text: style }, value);
        }
        local.boxes[element.id] = box;
        local.text[element.id] = fitted.scale < 1 ? fitted.paragraphs : withoutSizing(value);
        result.templateTextStyles[element.id] = { pad: style.pad, anchor: style.anchor, wrap: style.wrap, preserveSize: true };
        continue;
      }
      if (targetLayout.templateId === 'template_3' && element.name === 'history_text') {
        const lines = linesOf(source[element.id] ?? data.history ?? []).map(line => line.trim()).filter(Boolean);
        if (!lines.length) {
          local.text[element.id] = [[''], ...element.text.paragraphs.slice(1).map(() => false)];
          continue;
        }
        const [x, y, width, height] = element.box;
        const panel = entries.find(entry => entry.page === page && entry.element.name === 'history_rect')?.element;
        const citation = entries.find(entry => entry.page === page && entry.element.name === 'history_source')?.element;
        const panelBottom = panel ? panel.box[1] + panel.box[3] - 8 : y + height;
        const bottom = citation && scalar(local.text[citation.id]).trim()
          ? Math.min(panelBottom, citation.box[1] - 3) : panelBottom;
        const box = [x, y, width, Math.max(height, bottom - y)];
        const style = {
          ...element.text,
          paragraphs: element.text.paragraphs.map(paragraph => ({
            ...paragraph, spaceAfter: lines.length > element.text.paragraphs.length
              ? Math.min(paragraph.spaceAfter, 1.5) : paragraph.spaceAfter,
          })),
        };
        const paragraphs = lines.map(line => ({ runs: [line], bullet: style.paragraphs[0].bullet }));
        const fitted = fitTemplateText({ ...element, box, text: style }, paragraphs);
        local.boxes[element.id] = box;
        local.text[element.id] = [...fitted.paragraphs, ...style.paragraphs.slice(lines.length).map(() => false)];
        result.templateTextStyles[element.id] = { pad: style.pad, anchor: style.anchor, wrap: style.wrap, preserveSize: true };
        continue;
      }
      if (targetLayout.templateId === 'template_3' && element.name === 'generation_title') {
        const value = local.text[element.id];
        const [x, y, width, height] = element.box;
        const [left = 0, , right = 0] = element.text.pad || [];
        const needed = Math.ceil(measureTemplateTextWidth(element, value)) + left + right + 4;
        if (needed > width) local.boxes[element.id] = [x, y, needed, height];
        local.text[element.id] = withoutSizing(value);
        continue;
      }
      if (element.gdpCard) {
        local.text[element.id] = withoutSizing(local.text[element.id]);
        continue;
      }
      const gdpCard = targetLayout.templateId === 'template_3' && element.groupPath?.some(name =>
        /^gdp_(?:n|ppp|pc_ppp|growth)_card$/u.test(name));
      if (gdpCard) {
        const value = local.text[element.id];
        if (!element.name.endsWith('_caption') && Array.isArray(value)) {
          const [x, y, width, height] = local.boxes[element.id] || element.box;
          const [left = 0, , right = 0] = element.text.pad || [];
          const needed = Math.ceil(measureTemplateTextWidth(element, value)) + left + right + 4;
          if (needed > width) local.boxes[element.id] = [x, y, needed, height];
        }
        local.text[element.id] = withoutSizing(value);
        continue;
      }
      if (briefTitle && element.name === 'description') {
        const text = [[{ t: briefTitle, b: true }], ...local.text[element.id]];
        const donor = element.text.paragraphs[0];
        const style = { ...element.text, paragraphs: text.map(() => donor) };
        const box = local.boxes[element.id] || element.box;
        const initial = fitTemplateText({ ...element, box, text: style }, text);
        const panel = entries.find(entry => entry.page === page && entry.element.name === 'str_econ_rect')?.element;
        const height = panel ? panel.box[1] - box[1] - 6 : box[3];
        if (initial.scale < 1 && height > box[3]) {
          const expanded = [...box.slice(0, 3), height];
          local.boxes[element.id] = expanded;
          local.text[element.id] = fitTemplateText({ ...element, box: expanded, text: style }, text).paragraphs;
        } else local.text[element.id] = initial.paragraphs;
        result.templateTextStyles[element.id] = { pad: style.pad, anchor: style.anchor,
          wrap: style.wrap, preserveSize: true };
        continue;
      }
      if ((keepTemplateFonts || nativeTemplate1) && element.name === 'description') {
        let box = local.boxes[element.id] || element.box;
        if (keepTemplateFonts && !authoredGrowthComparison) {
          const nextPanel = entries.find(entry => entry.page === page && entry.element.name === 'str_econ_rect')?.element;
          const available = nextPanel ? nextPanel.box[1] - box[1] - 6 : box[3];
          if (available > box[3]) {
            box = [...box.slice(0, 3), available];
            local.boxes[element.id] = box;
          }
        }
        const value = local.text[element.id];
        const fitted = fitTemplateText({ ...element, box }, value);
        local.text[element.id] = fitted.scale < 1 ? fitted.paragraphs : withoutSizing(value);
        continue;
      }
      if (keepTemplateFonts) {
        local.text[element.id] = withoutSizing(local.text[element.id]);
        continue;
      }
      if (result.templateTextStyles[element.id]?.preserveSize || preserveAuthoredSize(targetLayout, element, local.text[element.id])) {
        const authoredHealthBreaks = newEducationHealth && page === 1
          && /^(?:out_pocket_exp|inf_mort|inf_mort_5)_caption$/.test(element.name);
        if (!authoredHealthBreaks && authoredTextMatches(element, local.text[element.id])) {
          local.text[element.id] = element.text.paragraphs;
        }
        continue;
      }
      if (nativeTemplate1) {
        local.text[element.id] = withoutSizing(local.text[element.id]);
        continue;
      }
      const box = local.boxes[element.id] || result.templateBoxes[element.id];
      const style = result.templateTextStyles[element.id];
      const fitBox = box && targetLayout.templateId === 'template_3' && element.name === 'pr_ru_list'
        ? [box[0], box[1], box[2], box[3] * .9] : box;
      const target = { ...element, ...(fitBox ? { box: fitBox } : {}), ...(style ? { text: { ...element.text, ...style } } : {}) };
      local.text[element.id] = fitTemplateText(target, local.text[element.id]).paragraphs;
    }
  }
  const previous = country.onNode || canonical.onNode;
  result.onNode = (node, id) => {
    if (previous) previous(node, id);
    const color = shapeFills[id];
    if (!/^#[0-9a-f]{6,8}$/i.test(color || '')) return;
    const properties = Array.from(node.childNodes || []).find((child) => child.namespaceURI === P && child.localName === 'spPr');
    if (!properties) return;
    let fill = Array.from(properties.childNodes).find((child) => child.namespaceURI === A && child.localName === 'solidFill');
    if (!fill) {
      fill = node.ownerDocument.createElementNS(A, 'a:solidFill');
      properties.appendChild(fill);
    }
    while (fill.firstChild) fill.removeChild(fill.firstChild);
    const rgb = node.ownerDocument.createElementNS(A, 'a:srgbClr');
    rgb.setAttribute('val', color.slice(1, 7).toUpperCase());
    fill.appendChild(rgb);
  };
  const previousFilled = country.onFilledNode || canonical.onFilledNode;
  result.onFilledNode = (node, id, page) => {
    if (previousFilled) previousFilled(node, id, page);
    const target = entries.find((entry) => Number(entry.page) === Number(page) && entry.element.id === id);
    if (target && own(result.pageOverrides[page]?.text, id)) {
      if (worldResources && /^top_com_\d+_rank$/.test(target.element.name || '')) {
        Array.from(node.getElementsByTagNameNS(A, 'p')).forEach(paragraph => {
          let properties = Array.from(paragraph.childNodes).find(child => child.namespaceURI === A && child.localName === 'pPr');
          if (!properties) { properties = node.ownerDocument.createElementNS(A, 'a:pPr'); paragraph.insertBefore(properties, paragraph.firstChild); }
          properties.setAttribute('algn', 'r');
        });
      }
      const box = result.templateBoxes[id];
      if (box) {
        const properties = Array.from(node.childNodes || []).find((child) => child.namespaceURI === P && child.localName === 'spPr');
        const transform = properties && Array.from(properties.childNodes).find((child) => child.namespaceURI === A && child.localName === 'xfrm');
        const extent = transform && Array.from(transform.childNodes).find((child) => child.namespaceURI === A && child.localName === 'ext');
        if (extent) {
          extent.setAttribute('cx', String(Math.round(Number(extent.getAttribute('cx')) * box[2] / target.element.box[2])));
          extent.setAttribute('cy', String(Math.round(Number(extent.getAttribute('cy')) * box[3] / target.element.box[3])));
        }
      }
      const style = result.templateTextStyles[id];
      if (style) {
        const body = Array.from(node.childNodes || []).find((child) => child.namespaceURI === P && child.localName === 'txBody');
        const properties = body && Array.from(body.childNodes).find((child) => child.namespaceURI === A && child.localName === 'bodyPr');
        if (properties) {
          ['lIns', 'tIns', 'rIns', 'bIns'].forEach((key, index) => properties.setAttribute(key, String(Math.round((style.pad?.[index] || 0) * 9525))));
          properties.setAttribute('anchor', style.anchor === 'flex-start' ? 't' : style.anchor === 'flex-end' ? 'b' : 'ctr');
          properties.setAttribute('wrap', style.wrap === true ? 'square' : 'none');
        }
      }
      if (style?.agroCrop || style?.projectLineSpacing) {
        Array.from(node.getElementsByTagNameNS(A, 'pPr')).forEach(properties => {
          Array.from(properties.childNodes).filter(child => child.namespaceURI === A && child.localName === 'lnSpc')
            .forEach(child => properties.removeChild(child));
          const spacing = node.ownerDocument.createElementNS(A, 'a:lnSpc');
          const value = node.ownerDocument.createElementNS(A, 'a:spcPct');
          value.setAttribute('val', String(Math.round((style.projectLineSpacing || 1) * 100000)));
          spacing.appendChild(value);
          properties.insertBefore(spacing, properties.firstChild);
        });
      }
      const actualBox = result.pageOverrides[page]?.boxes?.[id] || box;
      const fitBox = actualBox && targetLayout.templateId === 'template_3' && target.element.name === 'pr_ru_list'
        ? [actualBox[0], actualBox[1], actualBox[2], actualBox[3] * .9] : actualBox;
      if (targetLayout.templateId === 'template_1' && /^(?:import|export)_total$/.test(target.element.name)) {
        Array.from(node.getElementsByTagNameNS(A, 'lnSpc')).forEach(spacing => spacing.parentNode.removeChild(spacing));
      }
      if (keepTemplateFonts || nativeTemplate1 || style?.preserveSize
        || preserveAuthoredSize(targetLayout, target.element, result.pageOverrides[page].text[id])) return;
      fitFilledTemplateNode(node, { ...target.element, ...(fitBox ? { box: fitBox } : {}),
        ...(style ? { text: { ...target.element.text, ...style } } : {}) });
    }
  };
  return result;
};

