import layout from '../data/sheet/layout.json';
import { applyContent, sheetOf } from './content';
import { plainText } from './atlasData';

// Все диаграммы стран, включая индивидуальные альтернативы брифов.
// Названия разделов — интерфейс; данные и подписи — из того же импорта.
const definitions = [
  ['p1-gdp_chart', 'economy', 'Динамика роста ВВП', '', 'p1-gdp_source', '%', '0.0'],
  ['p1-gdp_structure_treemap', 'economy', 'Структура экономики', 'p1-gdp_str_year', 'p1-gdp_str_source', '% добавленной стоимости', '0.0%'],
  ['p1-debt_treemap', 'economy', 'Внешний долг по кредиторам', 'p1-debt_caption', 'p1-debt_source', '% ВВП', '0.0%'],
  ['p1-import_chart', 'economy', 'Импорт: товары и поставщики', 'p1-import_info', 'p1-import_source', '% по товарной группе', '0.0%'],
  ['p1-export_chart', 'economy', 'Экспорт: товары и покупатели', 'p1-export_title', 'p1-import_source', '% по товарной группе', '0.0%'],
  ['p1-investors_chart', 'economy', 'Ключевые инвесторы', 'p1-investors_info', 'p1-investors_source', '%', '0.0%'],
  ['p1-rem_chart', 'economy', 'Денежные переводы', 'p1-rem_info', 'p1-rem_source', '%', '0.0%'],
  ['p1-Chart 3596', 'economy', 'Международные резервы', '', 'p1-debt_source#2', 'млрд долл. США / мес. импорта', '0.0'],
  ['p1-generation_chart', 'energy', 'Структура выработки электроэнергии', '', '', '%', '0.0%'],
  ['p1-top_com_chart', 'resources', 'Добыча ресурсов', 'p1-top_com_info', 'p1-top_com_source', '% мировой добычи', '0.0%'],
  ['p1-agro_chart', 'resources', 'Сельское хозяйство', 'p1-agro_info', 'p1-agro_source', 'млн тонн', '#,##0.0'],
  ['p1-fishing_catch_chart', 'resources', 'Рыболовство: вылов', 'p1-fishing_catch_info', 'p1-fishing_catch_chart_source', 'тыс. тонн', '#,##0.0'],
  ['p1-fishing_processed_chart', 'resources', 'Переработка рыбы', 'p1-fishing_processed_info', 'p1-fishing_catch_chart_source', 'тыс. тонн', '#,##0.0'],
  ['p1-fishing_catch_chart#2', 'resources', 'Рыболовство: вылов', 'p1-fishing_catch_info#2', 'p1-fishing_catch_chart_source#2', 'тыс. тонн', '#,##0.0'],
  ['p1-fishing_processed_chart#2', 'resources', 'Переработка рыбы', 'p1-fishing_processed_info#2', 'p1-fishing_catch_chart_source#2', 'тыс. тонн', '#,##0.0'],
  ['p1-top_com_chart_alt_djibouti#2', 'resources', 'Выплаты за иностранные военные базы', 'p1-top_com_info_alt_djibouti#2', 'p1-top_com_alt_source_djibouti#2', 'млн долл. США / год', '0.0'],
  ['p1-top_com_alt_lesotho_prod', 'resources', 'Добыча алмазов', 'p1-top_com_info_alt_lesotho_prod', 'p1-top_com_alt_source', 'млн карат', '0.0'],
  ['p1-top_com_alt_eswatini_prod', 'resources', 'Добыча угля', 'p1-top_com_info_alt_eswatini_prod', 'p1-top_com_alt_source#2', 'тыс. тонн', '#,##0.0'],
  ['p1-top_com_alt_chad_prod', 'resources', 'Добыча нефти', 'p1-top_com_info_alt_chad_prod', 'p1-top_com_alt_source#4', 'млн тонн', '0.0'],
  ['p1-top_com_alt_south_sudan_prod', 'resources', 'Добыча нефти', 'p1-top_com_info_alt_south_sudan_prod', 'p1-top_com_alt_source#3', 'млн тонн', '0.0'],
  ['p1-agro_alt_equatorial_guinea_graph', 'resources', 'Производство сельхозкультур', 'p1-agro_alt_equatorial_guinea_info', 'p1-agro_alt_equatorial_guinea_source', 'тыс. тонн', '#,##0.0'],
  ['p2-pop_chart', 'people', 'Население и медианный возраст', '', 'p2-pop_source', 'млн человек / лет', '0.0'],
  ['p2-food_chart', 'food', 'Источники пищевой энергии', 'p2-food_info', 'p2-food_source', 'ккал на человека в день', '#,##0'],
  ['p2-water_chart', 'food', 'Доступ к воде', 'p2-water_caption', 'p2-water_source', '% населения', '0%'],
  ['p2-rem_chart_alt_equatorial_guinea', 'food', 'Продовольственный импорт по странам', 'p2-food_info_alt_equatorial_guinea#2', 'p2-food_source_alt_equatorial_guinea', '%', '0.0%'],
  ['p2-rem_chart_alt_equatorial_guinea#2', 'food', 'Продовольственный импорт по товарам', 'p2-food_info_alt_equatorial_guinea', 'p2-food_source_alt_equatorial_guinea', '%', '0.0%'],
  ['p2-roads_chart', 'transport', 'Покрытие автодорог', 'p2-roads_note', 'p2-map_source', '% протяжённости', '0%'],
  ['p2-rail_usage_chart', 'transport', 'Назначение железных дорог', '', 'p2-map_source', '% протяжённости', '0.0%'],
  ['p2-rail_status_chart', 'transport', 'Состояние железных дорог', '', 'p2-map_source', '% протяжённости', '0.0%'],
  ['p2-inbound_arrivals_chart', 'tourism', 'Туристические прибытия по странам', 'p2-tourism_info', 'p2-tourism_note', '%', '0.0%'],
  ['p2-inbound_arrivals_chart_alt_djibouti', 'tourism', 'Иностранные гости гостиниц', 'p2-tourism_info_alt_djibouti', '', '%', '0.0%'],
  ['p2-tourism_chart_somalia', 'tourism', 'Сомалийская диаспора по регионам', 'p2-tourism_info_alt_somalia', 'p2-tourism_note_alt_somalia', '%', '0.0%'],
  ['p2-tourism_alt_chart_mauritania', 'tourism', 'Динамика туристических прибытий', 'p2-tourism_info_alt_mauritania', '', 'тыс. человек', '0.0'],
  ['p2-tourism_alt_chart_south_sudan', 'tourism', 'Доходы от международного туризма', 'p2-tourism_info_alt_south_sudan', '', 'млн долл. США', '0.0'],
  ['p2-imp_ru_chart', 'russia', 'Экспорт России в страну', 'p2-imp_ru_title', 'p2-tr_ru_source', '', '#,##0.00'],
  ['p2-exp_ru_chart', 'russia', 'Импорт России из страны', 'p2-exp_ru_title', 'p2-tr_ru_source', '', '#,##0.00'],
  ['p2-imp_ru_chart_alt', 'russia', 'Экспорт России: динамика', 'p2-imp_ru_title_alt', 'p2-tr_ru_source', '', '#,##0.00'],
  ['p2-exp_ru_chart_alt', 'russia', 'Импорт России: динамика', 'p2-exp_ru_title_alt', 'p2-tr_ru_source', '', '#,##0.00'],
  ['p2-exp_ru_chart_alt_liberia', 'russia', 'Импорт России из Либерии', 'p2-exp_ru_title_alt_liberia', 'p2-tr_ru_source#3', 'млн долл. США', '#,##0.00'],
  ['p2-exp_ru_chart_alt_senegal', 'russia', 'Импорт России из Сенегала', 'p2-exp_ru_title_alt_senegal', 'p2-tr_ru_source#4', 'млн долл. США', '#,##0.00'],
];

export const CHART_DEFINITIONS = definitions.map(([id, topic, title, noteId, sourceId, unit, format]) =>
  ({ id, topic, title, noteId, sourceId, unit, format }));
const byId = new Map(CHART_DEFINITIONS.map(item => [item.id, item]));
export const CHART_COLORS = ['#173A54', '#4190CB', '#80B5DC', '#C0DAEE', '#326F9F', '#B3C5CE', '#D9D9D9'];
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const finite = value => typeof value === 'number' && Number.isFinite(value);

export const hasChartValues = chart => chart && chart.empty !== true && (
  (chart.nodes || []).some(node => finite(node.rawValue ?? node.value))
  || (chart.series || []).some(series => (series.values || []).some(finite))
);

// Формат Атласа всегда русский, независимо от выбранного языка выгрузки.
export const chartNumber = (value, format = '0.0') => {
  if (!finite(value)) return 'Нет данных';
  const decimals = Math.min(6, (format.match(/\.([0#]+)/)?.[1] || '').length);
  const percent = format.includes('%');
  return new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
    useGrouping: format.includes('#,') || format.includes('\\ '),
  }).format(value * (percent ? 100 : 1)) + (percent ? '%' : '');
};

export const seriesNumber = (series, value, index) => chartNumber(value, series.pointFormats[index] || series.format);

const templateText = (country, sheet, id) => {
  if (!id || (country.hidden || []).includes(id)) return '';
  if (country.text?.[id] !== undefined) return plainText(country.text[id]);
  const text = plainText(sheet?.elements.find(item => item.id === id)?.text?.paragraphs);
  return country.code !== 'MDG' && /Мадагаскар/i.test(text) ? '' : text;
};

export const countryCharts = country => Object.entries(country.charts || {})
  .filter(([id, chart]) => !(country.hidden || []).includes(id) && hasChartValues(chart))
  .map(([id, raw]) => {
    const definition = byId.get(id) || { id, topic: 'economy', title: 'Дополнительный показатель', unit: '', format: '0.0' };
    const sheet = sheetOf(layout, Number(id[1]), country);
    const element = sheet?.elements.find(item => item.id === id);
    const chart = element?.chart ? applyContent(element, { charts: { [id]: raw } }).chart : raw;
    const caption = key => templateText(country, sheet, key);
    const ownText = key => (country.hidden || []).includes(key) ? '' : plainText(country.text?.[key]);
    const series = (raw.series || []).map((item, index) => {
      const styled = chart.series?.[index] || {};
      const secondary = styled.axis === 'secondary' || (chart.kind !== 'line' && styled.kind === 'line');
      const factor = id === 'p2-pop_chart' && !secondary ? 0.001 : 1;
      let name = clean(item.name ?? styled.name);
      // В этих двух диаграммах подпись ряда осталась в тысячах,
      // хотя импорт и заголовок брифа уже используют миллионы.
      if (['p1-top_com_alt_lesotho_prod', 'p1-top_com_alt_south_sudan_prod'].includes(id)) name = name.replace('тыс.', 'млн');
      const displayFormat = format => factor === 0.001 ? format.replace(/,+$/, '') : format;
      return {
        key: `s${index}`, name: /^(?:#REF!|v)$/i.test(name) ? '' : name,
        color: item.color || styled.color || CHART_COLORS[index % CHART_COLORS.length],
        points: item.points || {}, kind: styled.kind || chart.kind || 'bar', secondary,
        values: (item.values || []).map(value => finite(value) ? value * factor : null),
        format: displayFormat(item.labels?.numFmt || (!secondary && raw.labelNumFmt) || (secondary ? '0.0' : definition.format)),
        pointFormats: Object.fromEntries(Object.entries(item.labels?.points || {})
          .filter(([, point]) => point.numFmt).map(([index, point]) => [index, displayFormat(point.numFmt)])),
        hiddenLabels: Object.entries(item.labels?.points || {}).filter(([, point]) => point.delete).map(([index]) => Number(index)),
      };
    });
    const categories = (raw.categories || []).map(clean);
    const grouped = id === 'p1-agro_chart';
    const groups = categories.map((_, index) => {
      if (!grouped) return null;
      const number = Number(chart.categoriesOuter?.[index - index % 2]);
      const crop = number === 5 ? ownText('p1-agro_others') : ownText(`p1-top_${number}_production_name`);
      return { key: Math.floor(index / 2), name: crop || `Культура ${number || Math.floor(index / 2) + 1}` };
    });
    const rows = categories.map((category, index) => ({ index, category, group: groups[index],
      label: groups[index] ? `${groups[index].name} · ${category}` : category,
      ...Object.fromEntries(series.map(item => [item.key, item.values[index] ?? null])),
    }));
    const extras = [];
    if (/^p1-(import|export)_chart$/.test(id)) {
      const totalId = id.replace('_chart', '_total');
      const totals = (country.hidden || []).includes(totalId) ? [] : country.text?.[totalId] || [];
      // Подписи в брифе записаны сверху вниз, категории графика — снизу
      // вверх. Привязываем объём к исходному индексу товарной группы.
      if (totals.length) extras.push({ name: 'Объём, млн долл. США', values: totals.map(p => plainText([p])).reverse() });
    }
    if (id === 'p2-roads_chart') extras.push({ name: 'Длина, км', values: categories.map((_, i) => ownText(`p2-roads_km_${categories.length - i}`)) });
    if (id === 'p1-top_com_chart') extras.push({ name: 'Место в мире', values: categories.map((_, i) => ownText(`p1-top_com_${categories.length - i}_rank`)) });
    const nodes = (raw.nodes || []).map((node, index) => ({
      name: [...new Set((node.path || []).map(clean))].join(' / '),
      value: node.value, rawValue: node.rawValue ?? node.value,
      color: node.color || CHART_COLORS[index % CHART_COLORS.length],
    }));
    let source = caption(definition.sourceId);
    if (id === 'p1-gdp_chart') source = series.map(item => item.name).filter(Boolean).join('; ');
    const foodTotals = id === 'p2-food_chart' ? ['p2-food_africa_total', 'p2-food_country_total'].map(ownText) : [];
    return {
      ...definition, kind: chart.kind || (nodes.length ? 'treemap' : 'bar'),
      horizontal: chart.barDir === 'bar', stacked: ['stacked', 'percentStacked'].includes(chart.grouping),
      fullPercent: chart.grouping === 'percentStacked' || ['p1-generation_chart', 'p2-water_chart'].includes(id),
      grouped,
      trade: /^p1-(import|export)_chart$/.test(id),
      ...(grouped ? {
        axisMax: raw.valMax,
        axisTicks: raw.valMax && raw.valUnit ? Array.from({ length: Math.round(raw.valMax / raw.valUnit) + 1 }, (_, i) => i * raw.valUnit) : undefined,
        format: raw.labelNumFmt || definition.format,
        segmentLabels: true,
      } : {}),
      categories, rows, series, nodes, extras, foodTotals,
      note: caption(definition.noteId), source,
      percent: definition.format?.includes('%'),
    };
  }).sort((a, b) => {
    const left = CHART_DEFINITIONS.findIndex(item => item.id === a.id);
    const right = CHART_DEFINITIONS.findIndex(item => item.id === b.id);
    return (left < 0 ? Infinity : left) - (right < 0 ? Infinity : right);
  });
