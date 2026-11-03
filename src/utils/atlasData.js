// Адаптер для сайта: данные брифов остаются единственным источником.
// Строки сохраняют авторское округление; числовые значения используются
// для цвета карты и сортировки, без попытки восстановить точность Excel.
import geography from '../data/atlas/geography.json';
import layout from '../data/sheet/layout.json';

export const REGIONS = {
  'Northern Africa': 'Северная Африка',
  'Western Africa': 'Западная Африка',
  'Middle Africa': 'Центральная Африка',
  'Eastern Africa': 'Восточная Африка',
  'Southern Africa': 'Южная Африка',
};
export const GEOGRAPHY = geography.features;
export const GEOGRAPHY_CONTEXT = geography.context || [];
export const GEOGRAPHY_SOURCE = geography.source;
const geographyByCode = new Map(GEOGRAPHY.map((item) => [item.code, item]));

export const plainText = (value) => (value || []).map((paragraph) => {
  const runs = Array.isArray(paragraph) ? paragraph : paragraph?.runs || [paragraph];
  return runs.map((run) => typeof run === 'object' ? run?.t || '' : String(run ?? '')).join('');
}).join(' ').trim();

// Только подписи источников могут наследоваться из шаблона. Числа страны
// никогда не подменяются примером Мадагаскара из PPTX.
export const briefSource = (country, id) => {
  if ((country.hidden || []).includes(id)) return 'Источник не указан';
  if (country.text?.[id]) return plainText(country.text[id]);
  const page = Number(id.slice(1, 2));
  const sheet = layout[`sheet${page}Variants`]?.[country.code] || layout.sheets.find((item) => item.index === page);
  return plainText(sheet?.elements?.find((item) => item.id === id)?.text?.paragraphs) || 'Источник не указан';
};

export const numericText = (value) => {
  const text = String(value ?? '').trim();
  if (!text || /^(?:—|–|-|нет|н\/д)$/i.test(text)) return null;
  const normalized = text.replace(/[\s\u00a0\u202f]/g, '').replace(/[%*]/g, '')
    .replace(/[−–]/g, '-').replace(',', '.');
  return /^-?\d+(?:\.\d+)?$/.test(normalized) ? Number(normalized) : null;
};

export const formatValue = (value, digits = 1) => value === null || value === undefined
  ? 'Нет данных' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits }).format(value);

export const METRICS = [
  { key: 'growth', label: 'Рост ВВП', short: 'Рост ВВП', unit: '%', topic: 'economy', source: 'МВФ / АБР, ряд страны', chart: true },
  { key: 'gdp', label: 'Номинальный ВВП', short: 'ВВП', unit: 'млрд долл. США', id: 'p1-gdp_n', year: '2025', topic: 'economy', sourceId: 'p1-sources_metrics' },
  { key: 'gdpPpp', label: 'ВВП по ППС на душу', short: 'ВВП на душу', unit: 'тыс. долл. США', id: 'p1-gdp_pc_ppp', year: '2025', topic: 'economy', sourceId: 'p1-sources_metrics' },
  { key: 'reserves', label: 'Международные резервы', short: 'Резервы', unit: 'мес. импорта', id: 'p1-res', yearId: 'p1-res_year', topic: 'economy', sourceId: 'p1-sources_metrics' },
  { key: 'population', label: 'Население', short: 'Население', unit: 'млн человек', id: 'p1-pop', year: '2025', topic: 'people', sourceId: 'p1-sources_metrics' },
  { key: 'fertility', label: 'Суммарная рождаемость', short: 'Рождаемость', unit: 'детей на женщину', id: 'p1-fert', year: '2024', topic: 'people', sourceId: 'p1-sources_metrics' },
  { key: 'health', label: 'Расходы на здравоохранение', short: 'Здравоохранение', unit: '% ВВП', id: 'p2-h_spend_sh_gdp', yearId: 'p2-h_spend_year', topic: 'people', source: 'ВОЗ, Всемирный банк, национальные источники' },
  { key: 'education', label: 'Расходы на образование', short: 'Образование', unit: '% ВВП', id: 'p2-gov_exp_on_edu_%_gdp', yearId: 'p2-gov_exp_on_edu_%_gdp_year', topic: 'people', sourceId: 'p2-edu_source' },
  { key: 'electricity', label: 'Доступ к электричеству', short: 'Электричество', unit: '% населения', id: 'p1-el_access', yearId: 'p1-TextBox 3467', topic: 'energy', source: 'Всемирный банк' },
  { key: 'outages', label: 'Компании с перебоями электричества', short: 'Перебои', unit: '% компаний', id: 'p1-el_firms', yearId: 'p1-el_firms_year', topic: 'energy', source: 'World Bank Enterprise Surveys' },
  { key: 'losses', label: 'Потери в электросетях', short: 'Потери в сетях', unit: '% выработки', id: 'p1-el_losses', yearId: 'p1-el_losses_year', topic: 'energy', source: 'Данные энергетического блока брифа' },
  { key: 'internet', label: 'Пользователи интернета', short: 'Интернет', unit: '% населения', id: 'p2-ind_internet', yearId: 'p2-ind_internet_year', topic: 'digital', sourceId: 'p2-digit_source' },
  { key: 'mobile', label: 'Пользователи мобильной связи', short: 'Мобильная связь', unit: '% населения', id: 'p2-ind_mob', yearId: 'p2-ind_mob_year', topic: 'digital', sourceId: 'p2-digit_source' },
  { key: 'social', label: 'Пользователи социальных сетей', short: 'Соцсети', unit: '% населения', id: 'p2-social_users', yearId: 'p2-social_users_year', topic: 'digital', sourceId: 'p2-digit_source' },
];

export const TOPICS = [
  { key: 'economy', label: 'Экономика', number: '01' },
  { key: 'resources', label: 'Ресурсы', number: '02' },
  { key: 'energy', label: 'Энергетика', number: '03' },
  { key: 'people', label: 'Население', number: '04' },
  { key: 'food', label: 'Еда и вода', number: '05' },
  { key: 'transport', label: 'Транспорт', number: '06' },
  { key: 'digital', label: 'Цифровая среда', number: '07' },
  { key: 'tourism', label: 'Туризм', number: '08' },
  { key: 'russia', label: 'Россия', number: '09' },
];

export const metricFor = (key) => METRICS.find((metric) => metric.key === key) || METRICS[0];

export const countryMetric = (country, key) => {
  const metric = metricFor(key);
  if (metric.chart) {
    const chart = country.charts?.['p1-gdp_chart'];
    const yearIndex = chart?.categories?.indexOf('2025') ?? -1;
    const series = chart?.series?.[1];
    const value = yearIndex >= 0 ? series?.values?.[yearIndex] ?? null : null;
    return { value, display: formatValue(value), year: '2025', source: series?.name?.replace(/\s+/g, ' ') || metric.source };
  }
  const hidden = (country.hidden || []).includes(metric.id);
  const text = hidden ? '' : plainText(country.text?.[metric.id]);
  const value = numericText(text);
  const yearText = metric.yearId ? plainText(country.text?.[metric.yearId]) : metric.year;
  const sourceId = metric.sourceId === 'p1-sources_metrics' && country.code === 'SSD'
    ? 'p1-sources_metrics_alt_south_sudan' : metric.sourceId;
  return {
    value, display: value === null ? 'Нет данных' : text.replace(/\s*%\s*$/, '').trim(),
    year: yearText?.match(/20\d{2}|19\d{2}/)?.[0] || 'Год не указан',
    source: sourceId ? briefSource(country, sourceId) : metric.source,
  };
};

export const countryRegion = (code) => REGIONS[geographyByCode.get(code)?.region] || 'Африка';

export const filterCountries = (countries, query = '', region = '') => {
  const needle = query.trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
  return countries.filter((country) => (!region || countryRegion(country.code) === region)
    && `${country.name} ${country.nameImf || ''} ${country.nameWb || ''} ${country.code}`
      .toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').includes(needle));
};

export const sortedCountries = (countries, key, descending = true) => [...countries].sort((a, b) => {
  if (key === 'name') return a.name.localeCompare(b.name, 'ru') * (descending ? -1 : 1);
  const left = countryMetric(a, key).value;
  const right = countryMetric(b, key).value;
  if (left === null && right === null) return a.name.localeCompare(b.name, 'ru');
  if (left === null) return 1;
  if (right === null) return -1;
  return (right - left) * (descending ? 1 : -1) || a.name.localeCompare(b.name, 'ru');
});

export const countryRows = (country) => METRICS.map((metric) => ({ ...metric, ...countryMetric(country, metric.key) }));

const csvCell = (value) => {
  let text = String(value ?? '');
  if (typeof value !== 'number' && /^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
export const countriesCsv = (countries) => '\uFEFF' + [
  ['Страна', 'ISO', 'Показатель', 'Значение', 'Подпись в брифе', 'Единица', 'Год', 'Источник'],
  ...countries.flatMap((country) => countryRows(country).map((row) => [
    country.name, country.code, row.label, row.value, row.display, row.unit, row.year, row.source,
  ])),
].map((row) => row.map(csvCell).join(';')).join('\r\n');

export const downloadAtlasCsv = (countries) => {
  const url = URL.createObjectURL(new Blob([countriesCsv(countries)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = countries.length === 1 ? `${countries[0].code}_показатели.csv` : 'Атлас_Африки.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
