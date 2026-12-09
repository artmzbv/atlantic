import brunei from '../data/countries/BRN.json';
import china from '../data/countries/CHN.json';
import usa from '../data/countries/USA.json';
import vietnam from '../data/countries/VNM.json';
import { template3Text, template3TourismText } from './template3Content';

const flat = value => Array.isArray(value) ? value.map(flat).join('') : value && typeof value === 'object' ? flat(value.t ?? value.runs) : String(value ?? '');
const element = (name, sample = '') => ({ name, text: { paragraphs: [{ runs: [
  { t: sample, sz: 34.67, font: 'Arial' },
  ...(/^gdp_(?:n|ppp|pc_ppp(?:_secondary)?)$/u.test(name) ? [{ t: ' тыс. долл. США', sz: 18.67, font: 'Arial' }] : []),
] }] } });
const run = (country, name, sample = '', context = {}) => template3Text(country, element(name, sample), { source: country.text, charts: country.charts, ...context });

test('uses authored agriculture and generation headings with country data', () => {
  const data = { generation_source: 'Ember', el_access: 100 };
  const charts = {
    'p1-agro_chart': { sourceYear: 2023, valueUnit: 'млн тонн' },
    'p1-generation_chart': { series: [
      { name: 'Ветроэнергетика', values: [.00335] },
      { name: 'Нефтепродукты и прочее ископаемое топливо', values: [.318627] },
      { name: 'Газ', values: [.632974] },
    ] },
  };
  const sample = { data, charts };
  expect(flat(run(sample, 'agro_info'))).toBe('Ресурсы и использование, млн т, 2023 г.');
  expect(flat(run(sample, 'generation_title'))).toBe('Выработка: газ 63%, нефтепродукты 32%');
  expect(flat(run(sample, 'generation_source'))).toBe('Источники: Всемирный банк; Ember.');
  expect(flat(run({ ...sample, data: { ...data, generation_year: 2025 } }, 'generation_source')))
    .toBe('Источники: Всемирный банк; Ember, 2025 г.');
  expect(flat(run({ ...sample, data: { ...data, generation_year: 2024 } }, 'generation_title')))
    .toBe('Выработка: газ 63%, нефтепродукты 32%, 2024 г.');
});

test('uses the country name rather than the review headline', () => {
  expect(flat(run({ ...brunei, name: 'Бруней' }, 'title', 'ГАНА', { source: { 'p1-title': [['Чужой заголовок обзора']] } }))).toBe('Бруней');
});

test('keeps numeric and unit runs at their authored sizes and reuses the per-capita value for its second tile', () => {
  const result = run(brunei, 'gdp_pc_ppp', '8,6');
  expect(result[0]).toEqual([{ t: '92,4', sz: 34.67, font: 'Arial' }, { t: ' тыс. долл. США', sz: 18.67, font: 'Arial' }]);
  expect(flat(run(brunei, 'gdp_pc_ppp_secondary', '8,6'))).toBe('92,4 тыс. долл. США');
  expect(flat(run(brunei, 'gdp_n', '114'))).toBe('15,0 млрд долл. США');
  expect(flat(run(brunei, 'gdp_ppp', '6'))).toBe('43,1 млрд долл. США');
  expect(flat(run(brunei, 'gdp_ppp_caption'))).toBe('ВВП по ППС, 2025 г.');
  expect(flat(run(brunei, 'gdp_pc_ppp_caption'))).toBe('ВВП по ППС на душу населения, 2025 г.');
  expect(flat(run({ data: {}, text: {} }, 'gdp_n', '114'))).toBe('');
});

test('converts four-digit GDP totals to trillions and retains authored unit style', () => {
  const country = { data: { gdp_n: 3956.067, gdp_ppp: 17197.369, gdp_pc_ppp: 11747 } };
  expect(flat(run(country, 'gdp_n'))).toBe('4,0 трлн долл. США');
  const result = run(country, 'gdp_ppp');
  expect(flat(result)).toBe('17,2 трлн долл. США');
  expect(result[0].map(run => run.sz)).toEqual([34.67, 18.67]);
  expect(flat(run(country, 'gdp_pc_ppp'))).toBe('11,7 тыс. долл. США');
  expect(flat(run({ data: { gdp_ppp: 999 } }, 'gdp_ppp'))).toBe('999 млрд долл. США');
});

test('fills the separate authored GDP values, units and world ranks', () => {
  const value = { ...brunei, data: { ...brunei.data, gdp_n_world_rank: 138 } };
  const render = (country, name) => flat(template3Text(country,
    { ...element(name), gdpCard: true }, { source: country.text }));
  expect(render(value, 'gdp_n')).toBe('15,0');
  expect(render(value, 'gdp_n_unit')).toBe('млрд долл. США');
  expect(render(value, 'gdp_n_rank')).toBe('138');
  expect(render({ data: { gdp_n_rank: 17 } }, 'gdp_n_rank')).toBe('');
  expect(render(usa, 'gdp_n')).toBe('30,8');
  expect(render(usa, 'gdp_n_unit')).toBe('трлн долл. США');
});

test('keeps CAGR percentage units and uses the designated forecast series rather than IMF or the misleading raw wb key', () => {
  expect(flat(run(brunei, 'gdp_cagr', '4,8%'))).toBe('0,6%');
  expect(flat(run({ data: { CAGR: .6, CAGR_w: 4.1522265850150175 } }, 'gdp_cagr_w', '4,8%'))).toBe('4,2%');
  expect(flat(run({ data: {} }, 'gdp_cagr_w', '4,8%'))).toBe('');
  const caption = { name: 'gdp_cagr_w_caption', text: { paragraphs: [
    { runs: [{ t: 'средний рост' }] }, { runs: [{ t: 'в мире' }] },
  ] } };
  const benchmark = { data: { CAGR_w: 4.1522265850150175 } };
  expect(flat(template3Text(benchmark, caption))).toContain('в мире');
  expect(template3Text(benchmark, caption, { forPowerPoint: true })).toEqual([null, null]);
  expect(flat(run(brunei, 'gdp_forecast_2027', '5,4%'))).toBe('1,9%');
  expect(flat(run({ ...brunei, data: { ...brunei.data, gdp_2026_wb: 999 } }, 'gdp_forecast_2026'))).toBe('1,2%');
  expect(flat(run(brunei, 'gdp_forecast_2027_caption'))).toBe('АБР, 2027 г.');
  expect(flat(run(vietnam, 'gdp_forecast_2026'))).toBe('6,8%');
  expect(flat(run(vietnam, 'gdp_forecast_2026_caption'))).toBe('ВБ, 2026 г.');
  expect(flat(run(brunei, 'gdp_growth'))).toBe('1,0% г./г.');
  expect(flat(run(brunei, 'gdp_growth_caption'))).toBe('Реальный рост ВВП, 2025 г.');
});

test('binds real education and health years and removes country/region comparisons', () => {
  expect(flat(run(brunei, 'school_enrollment_secondary_caption', 'среднее образование, 2024 г.'))).toBe('среднее образование, 2023 г.');
  expect(flat(run(brunei, 'gov_exp_on_edu_%_gdp_caption', 'госрасходы на образование, 2022 г.'))).toBe('госрасходы на образование, 2016 г.');
  expect(flat(run(brunei, 'inf_mort_caption', 'Гана / Африка, 2024 г.'))).toBe('Младенческая смертность (на 1 000 живорождений), 2012 г.');
  expect(flat(run(vietnam, 'beds_per_10000_caption', 'Гана / Африка, 2024 г.'))).toBe('коек на 10 тыс. чел., 2017 г.');
  expect(flat(run(brunei, 'el_access_caption', 'доступ к электричеству, 2024 г.'))).toBe('доступ к электричеству');
});

test('keeps meaningful static caption numbers and units while removing unsupported dates', () => {
  const empty = { data: {}, text: {}, charts: {} };
  expect(flat(run(empty, 'made_rec_paym_caption', 'цифровые платежи, 15+, 2024 г.'))).toBe('цифровые платежи, 15+');
  expect(flat(run(empty, 'price_mob_internet_caption', 'мобильные данные, 1 ГБ'))).toBe('мобильные данные, 1 ГБ');
  expect(flat(run(empty, 'datacenters_caption', 'ЦОДы в каталоге, 03.11.2026 г.'))).toBe('ЦОДы в каталоге');
  expect(flat(run(empty, 'debt_caption', 'Внешний долг: 31% ВВП, 2024 г.'))).toBe('Внешний долг, % ВВП');
  expect(run(empty, 'unrelated_value', 'sample')).toBeUndefined();
});

test('shows the available tourism contributions once as percentages in the third template', () => {
  const value = { data: { tour_dir_gdp: .019, tour_dir_gdp_year: 2025, tour_dir_empl: .025, tour_dir_empl_year: 2025 },
    text: { 'p2-tour_dir_gdp': [['1,9%']], 'p2-tour_dir_empl': [['2,5%']] } };
  expect(run(value, 'tourism_note')).toEqual([['Прямой вклад в ВВП – 1,9% (2025)'], ['В занятость – 2,5% (2025)']]);
  expect(run({ data: {}, text: {} }, 'tourism_note')).toEqual([['']]);
});


test('keeps the authored investor heading and the real breakdown year, with a percent-only caption', () => {
  const country = { data: { investors_year: 2024 }, text: {
    'p1-investors_info': [['Основные инвесторы в 2024 г., доля в %']],
    'p1-investors_caption': [['Доли партнеров, %']],
  }, charts: { 'p1-investors_chart': { sourceYear: 2024 } } };
  const before = JSON.stringify(country);
  expect(flat(run(country, 'investors_info', 'Иностранные инвесторы, 2022 г.'))).toBe('Иностранные инвесторы, 2024 г.');
  expect(flat(run(country, 'investors_caption', 'Доли партнеров, млн долл. США (в скобках)'))).toBe('Доли партнеров, %');
  const chartYear = { ...country, data: {}, charts: { 'p1-investors_chart': { sourceYear: 2023 } } };
  expect(flat(run(chartYear, 'investors_info', 'Иностранные инвесторы, 2022 г.'))).toBe('Иностранные инвесторы, 2023 г.');
  expect(JSON.stringify(country)).toBe(before);
});

test('summarizes reported sectors without equating manufacturing with all industry', () => {
  expect(flat(run(china, 'gdp_structure_headline')))
    .toBe('Промышленность формирует 30% ВВП, сельское хозяйство – 7%');
  expect(flat(run(brunei, 'gdp_structure_headline')))
    .toBe('Промышленность формирует 20% ВВП, сельское хозяйство – 1%');
  expect(flat(run(vietnam, 'gdp_structure_headline')))
    .toBe('Обрабатывающая промышленность формирует 25% ВВП');
  expect(flat(run({ data: {} }, 'gdp_structure_headline', 'Промышленность формирует 30% ВВП'))).toBe('');
});

test('uses the sector accounts year and sources when available, without inheriting sample values', () => {
  expect(flat(run(vietnam, 'gdp_str_year', 'Структура добавленной стоимости, % ВВП, 2025 г.')))
    .toBe('Структура добавленной стоимости, % ВВП');
  expect(flat(run({ ...vietnam, data: { ...vietnam.data, econ_str_year: 2024 } }, 'gdp_str_year')))
    .toBe('Структура добавленной стоимости, % ВВП, 2024 г.');
  expect(flat(run(vietnam, 'gdp_str_source', 'Источники:')))
    .toBe('Источник: Национальное статистическое управление Вьетнама. Показано 88% ВВП.');
  expect(flat(run(vietnam, 'gdp_str_source', '', { charts: { ...vietnam.charts,
    'p2-consumption_chart': { source: 'https://www.example.org/consumption' },
  } }))).toBe('Источники: Национальное статистическое управление Вьетнама, example.org. Показано 88% ВВП.');
  expect(flat(run({ data: {} }, 'gdp_str_source', 'Источники: АфБР'))).toBe('');
});

test('uses the reporting period from the structure source and ignores publication dates and lookup zeros', () => {
  const chart = { 'p1-gdp_structure_treemap': { nodes: [{ value: 1 }] } };
  const caption = 'Структура добавленной стоимости, % ВВП';
  const country = (econ_str_source) => ({ data: { econ_str_source }, charts: chart });
  expect(flat(run(country('Статотдел ООН, выпуск 2026 года · 2024'), 'gdp_str_year'))).toBe(caption + ', 2024 г.');
  expect(flat(run(country('Статотдел ООН · 2024/25 фин. год'), 'gdp_str_year'))).toBe(caption + ', 2024/25 фин. год');
  expect(flat(run(country('https://example.org/report-2026.pdf'), 'gdp_str_year'))).toBe(caption);
  expect(flat(run(country(0), 'gdp_str_source'))).toBe('');
});

test('shows only the structure publisher and factual coverage, excluding methodological comments', () => {
  const treemap = { nodes: [{ value: .88 }], partial: true, totalShare: 88 };
  const charts = { 'p1-gdp_structure_treemap': treemap };
  const data = {
    econ_str_source: 'Всемирный банк, WDI · 2018 · текущие цены. Отраслевая разбивка по национальной статистике.',
    econ_coverage_note: 'Пояснение к методике расчёта.',
  };
  expect(flat(run({ data, charts }, 'gdp_str_source'))).toBe('Источник: Всемирный банк. Показано 88% ВВП.');
  expect(flat(run({ data, charts: { 'p1-gdp_structure_treemap': { ...treemap, totalShare: 123 } } }, 'gdp_str_source')))
    .toBe('Источник: Всемирный банк.');
  expect(flat(run({ data: { econ_str_source: 'https://www.example.org/accounts' }, charts }, 'gdp_str_source')))
    .toBe('Источник: example.org. Показано 88% ВВП.');
});

test('binds the two active trade headings, their own years, and the authored units', () => {
  expect(flat(run(vietnam, 'import_title'))).toBe('Главная группа импорта – интегральные схемы');
  expect(flat(run(usa, 'export_title'))).toBe('Главная группа экспорта – механическое оборудование');
  expect(flat(run(vietnam, 'import_caption'))).toBe('Структура импорта, %, 2023 г.');
  expect(flat(run(usa, 'export_caption'))).toBe('Структура экспорта, %, 2025 г.');
  for (const side of ['import', 'export']) {
    const box = element(side + '_totals_unit', 'млрд долл. США');
    expect(template3Text(vietnam, box)).toBe(box.text.paragraphs);
    expect(run(vietnam, side + '_caption_reference')).toBeUndefined();
  }
});

test('sums partner trade over all commodity groups in billions of US dollars', () => {
  expect(run(vietnam, 'sum_1_imp')).toEqual([[{ t: '111', b: true, color: '#000000' }]]);
  expect(flat(run(vietnam, 'sum_6_imp'))).toBe('112');
  expect(flat(run(vietnam, 'sum_1_exp'))).toBe('61');
  expect(run(vietnam, 'sum_5_exp')).toEqual([[{ t: '128', b: true, color: '#000000' }]]);
  expect(flat(run(require('../data/countries/SAU.json'), 'sum_5_imp'))).toBe('0');
  expect(flat(run({ data: {} }, 'sum_1_imp'))).toBe('');
});

test('uses the balance year independently of the template example and the breakdown years', () => {
  const sample = 'сальдо внешней торговли товаров и услуг, 2024 г.';
  const label = 'Сальдо внешней торговли';
  expect(run(vietnam, 'tr_b_year', sample)).toEqual([[label], ['товарами и услугами, % ВВП, 2025 г.']]);
  expect(run(usa, 'tr_b_year', sample, { forPowerPoint: true }))
    .toEqual([[label], ['товарами и услугами, % ВВП, 2024 г.']]);
  const withoutBalanceYear = { ...vietnam, data: { ...vietnam.data, tr_b_year: undefined } };
  expect(run(withoutBalanceYear, 'tr_b_year', sample)).toEqual([[label], ['товарами и услугами, % ВВП']]);
});

test('binds the renamed Russian product share to the product share field', () => {
  expect(flat(run(vietnam, 'ru_export_rank_share', '30%'))).toBe('12%');
  expect(flat(run({ data: { ru_export_rank_share: .046 } }, 'ru_export_rank_share'))).toBe('4,6%');
  expect(flat(run({ data: { ru_export_rank_share: .05 } }, 'ru_export_rank_share'))).toBe('5%');
  expect(flat(run(vietnam, 'ru_export_share'))).toBe('0,5%');
  const tinyShare = { data: { ru_export_share: .00027, ru_export_share_rank: 43,
    ru_trade_share: .00041, ru_export_rank_share: .000025 } };
  expect(flat(run(tinyShare, 'ru_export_share'))).toBe('<0,1%');
  expect(flat(run(tinyShare, 'ru_trade_share'))).toBe('<0,1%');
  expect(flat(run(tinyShare, 'ru_export_rank_share'))).toBe('<0,1%');
  expect(flat(run({ data: { ru_export_rank_share: .25, good_from_russia_share: .2 } }, 'ru_export_rank_share'))).toBe('25%');
  expect(run(vietnam, 'good_from_russia_share')).toBeUndefined();
});

test('formats trade totals in whole billions without displaying a nonzero amount as zero', () => {
  const country = { data: { import_c1_total: 1437.25, import_c2_total: 485,
    export_c1_total: 30, export_c2_total: 1500, export_c3_total: 0 }, text: {} };
  expect(flat(run(country, 'imp_tot_1'))).toBe('1');
  expect(flat(run(country, 'imp_tot_2'))).toBe('<1');
  expect(flat(run(country, 'exp_tot_1'))).toBe('<1');
  expect(flat(run(country, 'exp_tot_2'))).toBe('2');
  expect(flat(run(country, 'exp_tot_3'))).toBe('0');
  expect(flat(run(country, 'exp_tot_4'))).toBe('');
});

test('uses the authored investor total font size on each web line', () => {
  const shape = { name: 'investors_total', text: { paragraphs: [{ runs: [
    { t: '11 ', sz: 16 }, { t: 'млрд долл. ', sz: 9.33 }, { t: 'США', sz: 9.33 },
  ] }] } };
  const formatted = template3Text({ data: { investors_total_mln: 178663 } }, shape);
  expect(formatted.flat().map(({ t, sz }) => [t, sz]))
    .toEqual([['179', 16], ['млрд долл.', 9.33], ['США', 9.33]]);
});

test('uses three authored investor-total lines in the web and PowerPoint', () => {
  const country = { data: {}, text: { 'p1-investors_total': [['70,38'], ['млрд долл. США']] } };
  expect(run(country, 'investors_total')).toEqual([['70'], ['млрд долл.'], ['США']]);
  expect(run(country, 'investors_total', '', { forPowerPoint: true })).toEqual([['70', 'млрд долл.', 'США']]);
  expect(run({ data: {}, text: {} }, 'investors_total')).toEqual([['']]);
});


test('keeps tourism cards visible and leaves unsupported years and growth blank', () => {
  const show = (name) => template3TourismText({ data: {} }, element(name), {});
  expect(flat(show('tourism_ru_arrivals_title'))).toBe('Поездок россиян в страну');
  expect(flat(show('tourism_ru_share_title'))).toBe('Доля россиян в прибытиях');
  expect(flat(show('tourism_ru_arrivals_value'))).toBe('–');
  expect(flat(show('tourism_ru_share_value'))).toBe('–');
  expect(show('tourism_ru_arrivals_year')).toBeNull();
  expect(show('tourism_ru_arrivals_growth_value')).toBeNull();
  expect(show('tourism_ru_share_year')).toBeNull();
});

test('fills the Russian tourist cards from country values and the named inbound series', () => {
  const data = { tourism_ru_arrivals: 1300000, tourism_ru_arrivals_year: 2025,
    tourism_ru_arrivals_growth: .34, tourism_ru_share: .039, tourism_ru_share_year: 2025 };
  expect(flat(template3TourismText({ data }, element('tourism_ru_arrivals_value'), {}))).toBe('1,3 млн');
  expect(flat(template3TourismText({ data }, element('tourism_ru_arrivals_growth_value'), {}))).toBe('+34%г./г.');
  expect(flat(template3TourismText({ data }, element('tourism_ru_share_value'), {}))).toBe('3,9%');
  const charts = { 'p2-inbound_arrivals_chart': { categories: ['Россия'],
    series: [{ values: [.06] }] } };
  expect(flat(template3TourismText({}, element('tourism_ru_share_value'), charts))).toBe('6%');
});

test.each([[178663.181292134, '179'], [4999, '5,0'], [5000, '5'], [2000, '2,0']])(
  'formats the investor total %s in billions', (raw, expected) => {
    const country = { data: { investors_total_mln: raw }, text: { 'p1-investors_total': [['178,66']] } };
    expect(run(country, 'investors_total')[0]).toEqual([expected]);
    expect(run(country, 'investors_total', '', { forPowerPoint: true })[0][0]).toBe(expected);
  }
);
