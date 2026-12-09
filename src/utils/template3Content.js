const flat = (value) => Array.isArray(value) ? value.map(flat).join('')
  : value && typeof value === 'object' ? flat(value.runs ?? value.t) : String(value ?? '');
const paragraphs = (text) => String(text ?? '').split('\n').map((line) => [line]);
const sampleText = (element) => (element.text?.paragraphs || []).map((p) => flat(p.runs || [])).join('\n');
const byName = (source, name) => source?.[name] ?? Object.entries(source || {})
  .find(([key]) => key.replace(/^p\d+-/, '') === name)?.[1];
const numeric = (value) => typeof value === 'number' && Number.isFinite(value);
const tradeBillions = (millions, fractionDigits = 0) => {
  const billions = millions / 1000;
  if (fractionDigits === 0 && billions > 0 && billions < .5) return '<1';
  return billions.toLocaleString('ru-RU', {
    minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits,
  });
};
const year = (value) => {
  const match = String(value ?? '').match(/\b((?:19|20)\d{2})\b/u);
  return match ? match[1] : '';
};
const numberText = (value, fixed = false) => value.toLocaleString('ru-RU', {
  minimumFractionDigits: fixed ? 1 : 0, maximumFractionDigits: 1,
});
const percent = (value, fixed = false) => numeric(value) ? `${numberText(value, fixed)}%` : '';
const russiaPercent = value => value > 0 && value < .05 ? '<0,1%' : percent(value);
const sourceNumber = (source, data, metric) => {
  const supplied = flat(byName(source, metric)).replace(/\s*(?:млрд|тыс\.).*$/u, '').trim();
  if (/^[+−–-]?\d[\d\s.,]*$/u.test(supplied)) return supplied;
  if (!numeric(data[metric])) return '';
  const value = metric === 'gdp_pc_ppp' ? data[metric] / 1000 : data[metric];
  return numberText(value, metric === 'gdp_pc_ppp' || Math.abs(value) < 100);
};
const gdpNumberAndUnit = (source, data, metric) => {
  const value = sourceNumber(source, data, metric);
  if (!value) return { value, unit: '' };
  if (metric === 'gdp_pc_ppp') return { value, unit: 'тыс. долл. США' };
  const billions = Number(value.replace(/\s/gu, '').replace(',', '.'));
  return billions >= 1000
    ? { value: numberText(billions / 1000, true), unit: 'трлн долл. США' }
    : { value, unit: 'млрд долл. США' };
};
const sectorShare = (data, treemap, sector) => {
  const share = data[sector];
  if (numeric(share) && share >= 0 && share <= 100) return share;
  const leaves = (treemap?.nodes || []).filter(node => node.path?.[0] === sector && numeric(node.value));
  return leaves.length ? 100 * leaves.reduce((sum, node) => sum + node.value, 0) : undefined;
};
const economySourceName = (value) => {
  const label = flat(value).split(/\r?\n|\s*Указанные доли\s*–/u)[0].trim()
    .replace(/^Источники?\s*:\s*/iu, '').replace(/\.$/u, '');
  return label.match(/^https?:\/\/(?:www\.)?([^/?#\s]+)/iu)?.[1] || label;
};
const economyPublisher = (value) => {
  const name = economySourceName(value).split(/\s*[·,;]\s*|\.\s+/u, 1)[0].trim();
  return /\p{L}/u.test(name) && !/^(?:н\/д|n\/a|нет данных|no data)$/iu.test(name) ? name : '';
};
const taggedEconomyPeriod = (value) => {
  const tag = flat(value).split(/[·\r\n]/u).map(part => part.trim())
    .find(part => /^(?:19|20)\d{2}(?:\/\d{2}\s+фин\.\s+год|\s*г\.?)?$/u.test(part));
  return tag?.includes('/') ? tag : tag ? year(tag) + ' г.' : '';
};
const withUnit = (element, value, unit) => {
  if (!value) return paragraphs('');
  const runs = (element.text?.paragraphs || []).flatMap((p) => p.runs || []);
  const first = runs.find((run) => /\d/u.test(run.t || '')) || runs[0] || {};
  const second = runs.find((run) => /млрд|тыс\./u.test(run.t || '') && run !== first) || runs[1] || first;
  return [[{ ...first, t: value }, { ...second, t: unit }]];
};
const chartValue = (chart, series, targetYear) => {
  const index = (chart?.categories || []).findIndex((value) => String(value) === String(targetYear));
  const value = index < 0 ? undefined : series?.values?.[index];
  return numeric(value) ? value : undefined;
};
const countryImf = (chart) => chart?.series?.find((series) => /МВФ|\bIMF\b/iu.test(series.name || '')
  && !/Африк|АЮС|\bworld\b|(?:^|\s|,)Мир(?:\s|,|$)/iu.test(series.name || ''));
const forecast = (chart, data) => chart?.series?.find((series) => series.forecastProvider
  && (!data.gdp_forecast_provider || series.forecastProvider === data.gdp_forecast_provider));
const providerText = (series, data) => {
  const provider = series?.forecastProvider || data.gdp_forecast_provider;
  const short = provider === 'asian-development-bank' ? 'АБР' : provider === 'world-bank' ? 'ВБ' : '';
  const edition = series?.forecastEdition || data.gdp_forecast_edition;
  const match = String(edition ?? '').match(/^(\d{4})-(0[1-9]|1[0-2])$/u);
  const months = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  return [short, match ? `${months[Number(match[2]) - 1]} ${match[1]} г.` : ''].filter(Boolean).join(', ');
};
const metricCaptions = {
  school_enrollment_primary: ['начальное образование', 'school_enrollment_primary_year', true],
  school_enrollment_secondary: ['среднее образование', 'school_enrollment_secondary_year', true],
  school_enrollment_tertiary: ['высшее образование', 'school_enrollment_tertiary_year', true],
  'gov_exp_on_edu_%_gdp': ['госрасходы на образование', 'gov_exp_on_edu_%_gdp_year', true],
  h_spend_sh_gdp: ['Текущие расходы на здравоохранение, % ВВП', 'h_spend_year'],
  out_pocket_exp: ['Расходы «из кармана», % текущих расходов на здравоохранение', 'out_pocket_exp_year'],
  basic_sanit: ['Охват населения базовой санитарией', 'basic_sanit_year'],
  beds_per_10000: ['коек на 10 тыс. чел.', 'beds_per_10000_year'],
  inf_mort: ['Младенческая смертность (на 1 000 живорождений)', 'inf_mort_year'],
  el_access: ['доступ к электричеству', 'el_access_year'],
  el_firms: ['компании с перебоями', 'el_firms_year'],
  el_losses: ['потери в электросетях', 'el_losses_year'],
};
const staticCaptions = {
  ru_trade_share_caption: 'доля товарооборота',
  ru_import_rank_caption: 'Россия в импорте',
  ru_export_rank_caption: 'Россия в экспорте',
  ru_fertilizer_import_caption: 'импорт удобрений из России',
};
const withoutAuthoredYear = (value) => String(value)
  .replace(/\b\d{1,2}[./]\d{1,2}[./](?:19|20)\d{2}\s*г?\.?/gu, '')
  .replace(/\b(?:19|20)\d{2}(?:\s*[–−-]\s*(?:19|20)\d{2})?\s*(?:гг?\.?|годы?)?/gu, '')
  .replace(/\s*,\s*(?=,|$)/gu, '').replace(/\s+/gu, ' ').trim().replace(/[,;:]\s*$/u, '');

const russiaTradeShare = (data) => {
  const period = year(data.tr_ru_year);
  if (!period || period !== year(data.import_date) || period !== year(data.export_date)) return null;
  const totals = ['import', 'export'].flatMap((side) => Array.from({ length: 10 },
    (_, index) => data[side + '_c' + (index + 1) + '_total']));
  if (!totals.every(numeric) || !numeric(data.imp_ru_total_mln) || !numeric(data.exp_ru_total_mln)) return null;
  const world = totals.reduce((sum, row) => sum + row, 0);
  const russia = data.imp_ru_total_mln + data.exp_ru_total_mln;
  if (world <= 0 || russia < 0 || russia > world) return null;
  return { period, total: russia, share: 100 * russia / world };
};

export const template3TourismText = (country, element, charts) => {
  const { name } = element;
  const isChina = country.code === 'CHN';
  const authored = element.text.paragraphs;
  const inbound = charts['p2-inbound_arrivals_chart'];
  const outbound = charts['p2-outbound_arrivals_chart'];
  if (name === 'tourism_info') {
    if (!inbound && !outbound) return null;
    return isChina && !outbound?.sourceShareNote
      ? authored : paragraphs(outbound?.sourceShareNote || 'География туризма');
  }
  if (name === 'inbound_arrivals_caption' || name === 'outbound_departures_caption') {
    const chart = name === 'inbound_arrivals_caption' ? inbound : outbound;
    if (!chart?.series?.some(series => series.values?.some(numeric))) return null;
    const sample = sampleText(element);
    const sampleYear = year(sample);
    const period = year(chart.sourceYear) || (isChina ? sampleYear : '');
    const caption = withoutAuthoredYear(sample);
    return period && period === sampleYear
      ? authored : paragraphs(period ? caption + ', ' + period + ' г.' : caption);
  }
  const data = country.data || {};
  if (name.startsWith('tourism_ru_arrivals_')) {
    const count = data.tourism_ru_arrivals;
    const available = numeric(count) && count >= 0;
    if (name === 'tourism_ru_arrivals_title') return paragraphs(isChina ? 'Поездок россиян в Китай' : 'Поездок россиян в страну');
    if (name === 'tourism_ru_arrivals_value') return available ? [[numberText(count / 1000000), ' млн']] : paragraphs('–');
    if (!available) return null;
    if (name === 'tourism_ru_arrivals_year') {
      const period = year(data.tourism_ru_arrivals_year);
      return period ? paragraphs(period + ' г.') : null;
    }
    if (name === 'tourism_ru_arrivals_growth_value') {
      const growth = data.tourism_ru_arrivals_growth;
      return numeric(growth) ? [[growth > 0 ? '+' : growth < 0 ? '−' : '', numberText(Math.abs(growth) * 100), '%'],
        ['г./г.']] : null;
    }
  }
  if (name.startsWith('tourism_ru_share_')) {
    const index = inbound?.categories?.findIndex(label => /^Россия$/iu.test(String(label).trim())) ?? -1;
    const fromWorkbook = inbound?.series?.[0]?.values?.[index];
    const explicit = numeric(data.tourism_ru_share);
    const share = explicit ? data.tourism_ru_share : fromWorkbook;
    const available = numeric(share) && share >= 0 && share <= 1;
    if (name === 'tourism_ru_share_title') return paragraphs('Доля россиян в прибытиях');
    if (name === 'tourism_ru_share_value') return available ? [[numberText(share * 100), '%']] : paragraphs('–');
    if (!available) return null;
    if (name === 'tourism_ru_share_year') {
      const period = year(explicit ? data.tourism_ru_share_year : inbound?.sourceYear);
      return period ? paragraphs(period + ' г.') : null;
    }
  }
  return undefined;
};

// Called only for the third template, after generic country bindings.
export const template3Text = (country, element, { source = {}, charts = {}, currentValue, forPowerPoint, newEducationHealth } = {}) => {
  const worldYear = element.semanticName || element.name || '';
  if (/^(?:primary|secondary|tertiary|gov)_world_year$/.test(worldYear)) {
    const actualYear = year(country.data?.[worldYear]);
    return paragraphs(actualYear ? actualYear + ' г.' : '');
  }
  const tourismField = (element.semanticName || '').match(/^(tour_dir_(?:gdp|empl))_(caption|year)$/u);
  if (tourismField) {
    const [, metric, slot] = tourismField;
    if (slot === 'caption') return element.text?.paragraphs || paragraphs('');
    const supplied = flat(byName(source, metric)).trim();
    if (!numeric(country.data?.[metric]) && (!supplied || /^[-–\u2014−]+$/u.test(supplied))) return paragraphs('');
    const actualYear = year(country.data?.[`${metric}_year`] ?? byName(source, `${metric}_year`));
    return paragraphs(actualYear ? `${actualYear} г.` : '');
  }
  const name = element.name || '';
  const data = country.data || {};
  if (name === 'water_caption_short') {
    const chart = charts['p2-water_chart'];
    if (!chart?.series?.some(series => series.values?.some(numeric))) return paragraphs('');
    const period = year(chart.sourceYear);
    return paragraphs('% населения' + (period ? ', ' + period + ' г.' : ''));
  }
  if (name === 'infra_source' || name === 'infra_transport_source') {
    const supplied = [byName(source, name), data[name],
      byName(source, 'infra_transport_source'), data.infra_transport_source]
      .find(value => (typeof value === 'string' || Array.isArray(value)) && flat(value).trim());
    if (typeof supplied === 'string') {
      const citation = supplied.trim();
      return paragraphs(/^Источники?\s*:/iu.test(citation) ? citation : 'Источник: ' + citation);
    }
    return supplied || element.text?.paragraphs;
  }
  if (name === 'digital_title') return element.text?.paragraphs;
  const economy = charts['p1-gdp_structure_treemap'];
  if (name === 'gdp_structure_headline') {
    const industry = percent(sectorShare(data, economy, 'Промышленность'));
    const agriculture = percent(sectorShare(data, economy, 'Сельское, лесное и рыбное хозяйство'));
    const manufacturing = percent(sectorShare(data, economy, 'Обрабатывающая промышленность'));
    if (industry) return paragraphs('Промышленность формирует ' + industry + ' ВВП'
      + (agriculture ? ', сельское хозяйство – ' + agriculture : ''));
    if (manufacturing) return paragraphs('Обрабатывающая промышленность формирует ' + manufacturing + ' ВВП');
    if (agriculture) return paragraphs('Сельское хозяйство формирует ' + agriculture + ' ВВП');
    const services = percent(sectorShare(data, economy, 'Сфера услуг'));
    return paragraphs(services ? 'Сфера услуг формирует ' + services + ' ВВП' : '');
  }
  if (name === 'gdp_str_year') {
    const period = year(data.econ_str_year) || year(data.gdp_str_year)
      || year(economy?.sourceYear) || year(flat(byName(source, name)));
    const captionPeriod = data.econ_str_period || (period ? period + ' г.'
      : taggedEconomyPeriod(data.econ_str_source) || taggedEconomyPeriod(data.gdp_str_source));
    return paragraphs('Структура добавленной стоимости, % ВВП' + (captionPeriod ? ', ' + captionPeriod : ''));
  }
  if (name === 'gdp_str_source') {
    const valueAdded = economy?.nodes?.length && [data.econ_str_source, data.gdp_str_source,
      economy.source, byName(source, name)].map(economyPublisher).find(Boolean);
    const consumption = economySourceName(charts['p2-consumption_chart']?.source);
    const providers = [...new Set([valueAdded, consumption].filter(Boolean))];
    const citation = providers.length
      ? (providers.length === 1 ? 'Источник: ' : 'Источники: ') + providers.join(', ') + '.' : '';
    const coverage = economy?.partial && numeric(economy.totalShare)
      && economy.totalShare > 0 && economy.totalShare < 100
      ? 'Показано ' + economy.totalShare.toLocaleString('ru-RU', {
        maximumFractionDigits: economy.coveragePrecision ?? 1,
      }) + '% ВВП.' : '';
    return paragraphs([citation, coverage].filter(Boolean).join(' '));
  }
  const tradeTotal = name.match(/^total_(import|export)_(value|year)$/u);
  if (tradeTotal) {
    const [, flow, slot] = tradeTotal;
    const totals = Array.from({ length: 10 }, (_, index) => data[flow + '_c' + (index + 1) + '_total']);
    if (!totals.every(amount => numeric(amount) && amount >= 0)) return paragraphs('');
    if (slot === 'year') {
      const period = year(data[flow + '_date']);
      return paragraphs((flow === 'import' ? 'импорт' : 'экспорт') + (period ? ', ' + period + ' г.' : ''));
    }
    const millions = totals.reduce((sum, amount) => sum + amount, 0);
    const trillions = millions > 1_000_000;
    const amount = trillions ? numberText(millions / 1_000_000, true) : tradeBillions(millions);
    const unit = (trillions ? 'трлн' : 'млрд') + ' долл. США' + (sampleText(element).trim().endsWith('.') ? '.' : '');
    const separateSpace = element.text?.paragraphs?.[0]?.runs?.length === 3;
    return [separateSpace ? [amount, ' ', unit] : [amount + ' ', unit]];
  }

  const volume = name.match(/^(imp|exp)_tot_(\d+)$/u);
  if (volume) {
    const side = volume[1] === 'imp' ? 'import' : 'export';
    const amount = data[`${side}_c${volume[2]}_total`];
    if (!numeric(amount)) return paragraphs('');
    return paragraphs(tradeBillions(amount, 3));
  }
  const partnerSum = name.match(/^sum_([1-6])_(imp|exp)$/u);
  if (partnerSum) {
    const [, slot, flow] = partnerSum;
    const side = flow === 'imp' ? 'import' : 'export';
    const partner = Number(slot) - 1;
    const shareKeys = ['p1', 'p2', 'p3', 'p4', 'p5', 'other'];
    let millions = 0;
    for (let group = 1; group <= 10; group += 1) {
      const prefix = `${side}_c${group}_`;
      const total = data[prefix + 'total'];
      const shares = shareKeys.map(key => data[prefix + key]);
      if (!numeric(total) || total < 0 || !shares.every(share => numeric(share) && share >= 0)) return paragraphs('');
      if (!total) continue;
      const allShares = shares.reduce((sum, share) => sum + share, 0);
      if (!allShares) return paragraphs('');
      // В экспортной легенде четыре партнёра. Пятый входит в «Прочие».
      const share = flow === 'exp' && partner === 4 ? shares[4] + shares[5] : shares[partner];
      millions += total * share / allShares;
    }
    return [[{ t: tradeBillions(millions, 3), b: true, color: '#000000' }]];
  }
  if (name === 'investors_total') {
    const supplied = flat(byName(source, name)?.[0]).trim();
    const total = numeric(data.investors_total_mln) ? data.investors_total_mln / 1000
      : supplied ? Number(supplied.replace(/\s/gu, '').replace(',', '.')) : null;
    const amount = numeric(total)
      ? Math.abs(total) < 5 ? numberText(total, true) : total.toLocaleString('ru-RU', { maximumFractionDigits: 0 })
      : supplied;
    if (!amount) return paragraphs('');
    const lines = [amount, 'млрд долл.', 'США'];
    if (forPowerPoint) return [lines];
    const styles = element.text?.paragraphs?.flatMap(paragraph => paragraph.runs || []) || [];
    return lines.map((text, index) => [styles.length >= lines.length ? { ...styles[index], t: text } : text]);
  }
  if (name === 'agro_info' && charts['p1-agro_chart']) {
    const chart = charts['p1-agro_chart'];
    const period = year(chart.sourceYear ?? data.agro_year);
    const unit = String(chart.valueUnit || 'млн т').replace(/тонн(?:а|ы)?$/u, 'т');
    return paragraphs(['Ресурсы и использование', unit, period && period + ' г.'].filter(Boolean).join(', '));
  }
  if (name === 'generation_title' && charts['p1-generation_chart']) {
    const chart = charts['p1-generation_chart'];
    const fuelNames = {
      Газ: 'газ', Уголь: 'уголь', 'Нефтепродукты и прочее ископаемое топливо': 'нефтепродукты',
      Ветроэнергетика: 'ВЭС', Биоэнергетика: 'биоэнергетика', 'Солнечная энергетика': 'СЭС',
      Гидроэнергетика: 'ГЭС', 'Атомная энергетика': 'АЭС', 'Прочие возобновляемые источники': 'прочие ВИЭ',
    };
    const leading = (chart.series || []).filter(series => series.values?.[0] > 0)
      .sort((a, b) => b.values[0] - a.values[0]).slice(0, 2)
      .map(series => (fuelNames[series.name] || series.name.toLocaleLowerCase('ru-RU'))
        + ' ' + Math.round(series.values[0] * 100) + '%');
    const period = year(chart.sourceYear ?? data.generation_year);
    return paragraphs(leading.length ? 'Выработка: ' + [...leading, period && period + ' г.'].filter(Boolean).join(', ') : '');
  }
  if (name === 'generation_source' && typeof data.generation_source === 'string' && data.generation_source.trim()) {
    const period = year(data.generation_year);
    const provider = data.generation_source.trim() + (period ? ', ' + period + ' г.' : '');
    const powerIndicators = ['el_access', 'el_firms', 'el_losses'].some(key => numeric(data[key]));
    const citation = provider.endsWith('.') ? provider : provider + '.';
    return paragraphs((powerIndicators ? 'Источники: Всемирный банк; ' : 'Источник: ') + citation);
  }
  if (name === 'tr_ru_source') {
    return charts['p2-imp_ru_chart'] || charts['p2-exp_ru_chart']
      ? element.text.paragraphs : paragraphs('');
  }
  if (name === 'import_title' || name === 'export_title') {
    const side = name === 'export_title' ? 'export' : 'import';
    return paragraphs(flat(byName(source, side + '_subtitle')) || (side === 'import' ? 'Импорт' : 'Экспорт'));
  }
  if (name === 'import_caption' || name === 'export_caption') {
    const importing = name === 'import_caption';
    const period = year(importing ? data.import_date : data.export_date);
    return paragraphs(`Структура ${importing ? 'импорта' : 'экспорта'}, %${period ? ', ' + period + ' г.' : ''}`);
  }
  if (name === 'import_source' || name === 'import_totals_unit' || name === 'export_totals_unit') {
    return element.text.paragraphs;
  }
  if (name === 'res_year') {
    const actualYear = year(data.res_year ?? byName(source, 'res_year'));
    return paragraphs('резервы в месяцах импорта' + (actualYear ? ', ' + actualYear + ' г.' : ''));
  }
  if (name === 'tr_b_year') {
    const actualYear = year(data.tr_b_year);
    return paragraphs('Сальдо внешней торговли\nтоварами и услугами, % ВВП'
      + (actualYear ? ', ' + actualYear + ' г.' : ''));
  }
  const chart = charts['p1-gdp_chart'];
  const imf = countryImf(chart);
  const nominalYear = year(data.gdp_n_year ?? byName(source, 'gdp_n_year'));
  const gdpYear = year(data.gdp_growth_year) || nominalYear;
  const flowMatch = name.match(/^ru_(import|export)_share(?:_rank|_year)?$/u);
  const flow = name === 'ru_import_year' ? 'import' : flowMatch?.[1];
  if (flow) {
    const prefix = 'ru_' + flow + '_share';
    const rank = data[prefix + '_rank'];
    const share = data[prefix];
    if (!Number.isInteger(rank) || rank < 1 || !numeric(share) || share < 0 || share > 1) return paragraphs('');
    if (name === prefix + '_rank') return paragraphs(rank + '-е место');
    if (name === prefix) {
      return paragraphs(russiaPercent(share * 100));
    }
    const period = year(data.ru_trade_share_year);
    const label = flow === 'import' ? 'Россия в импорте' : 'Россия в экспорте';
    return paragraphs(label + (period ? ', ' + period : ''));
  }
  if (name === 'good_from_russia') {
    return paragraphs(typeof data.good_from_russia === 'string' ? data.good_from_russia : '');
  }
  if (name === 'ru_export_rank_share') {
    const share = data.ru_export_rank_share ?? data.good_from_russia_share;
    if (!numeric(share) || share < 0 || share > 1) return paragraphs('');
    const value = share * 100;
    return paragraphs(value > 5 ? Math.round(value) + '%' : russiaPercent(value));
  }
  if (name === 'ru_trade_share_rank' || name === 'good_from_russia_rank') {
    const rank = data[name];
    return paragraphs(Number.isInteger(rank) && rank > 0 ? `${rank}-е место` : '');
  }
  if (name === 'ru_trade_share' || name === 'ru_trade_share_caption') {
    const share = data.ru_trade_share;
    if (numeric(share) && share >= 0 && share <= 1) {
      if (name === 'ru_trade_share') {
        return paragraphs(russiaPercent(share * 100));
      }
      const period = year(data.ru_trade_share_year);
      return paragraphs(period
        ? 'доля товарооборота с\nРоссией, ' + period + ' г.'
        : 'доля товарооборота с Россией');
    }
    const trade = russiaTradeShare(data);
    if (trade) {
      if (name === 'ru_trade_share') {
        return paragraphs(russiaPercent(trade.share));
      }
      return paragraphs('товарооборота, ' + trade.total.toLocaleString('ru-RU', { maximumFractionDigits: 1 })
        + ' млн долл. США, ' + trade.period + ' г.');
    }
  }
  if (name === 'tourism_note') {
    const lines = [['tour_dir_gdp', 'Прямой вклад в ВВП'], ['tour_dir_empl', 'В занятость']]
      .map(([key, label]) => {
        if (!numeric(data[key]) || data[key] < 0 || data[key] > 1) return '';
        const value = flat(byName(source, key)) || percent(data[key] * 100);
        const actualYear = year(data[`${key}_year`]);
        return `${label} – ${value}${actualYear ? ` (${actualYear})` : ''}`;
      }).filter(Boolean);
    return paragraphs(lines.join('\n'));
  }
  if (name === 'investors_info' && (data.investors_year || charts['p1-investors_chart']?.sourceYear)) {
    const actualYear = year(data.investors_year ?? charts['p1-investors_chart']?.sourceYear);
    const label = withoutAuthoredYear(sampleText(element)) || 'Иностранные инвесторы';
    return paragraphs(`${label}${actualYear ? `, ${actualYear} г.` : ''}`);
  }
  if (name === 'title') return paragraphs(country.name || '');
  const healthBenchmark = name.match(/^(h_spend_sh_gdp|out_pocket_exp|basic_sanit)_world(_year)?$/u);
  if (healthBenchmark) {
    const key = healthBenchmark[1] + '_world';
    const value = data[key];
    if (!numeric(value) || value < 0 || value > 100) return paragraphs('');
    if (healthBenchmark[2]) {
      const period = year(data[key + '_year']);
      return paragraphs(period ? period + ' г.' : '');
    }
    const display = String(Math.round(value));
    const suffix = sampleText(element).trim().endsWith('%') ? '%' : '';
    const runs = element.text?.paragraphs?.[0]?.runs;
    return suffix && runs?.length > 1 && runs.at(-1).t === '%' ? [[display, suffix]] : paragraphs(display + suffix);
  }
  if (name === 'inf_mort_world_reference' && Object.hasOwn(data, 'inf_mort_world')) {
    return paragraphs(numeric(data.inf_mort_world) ? Math.round(data.inf_mort_world) : '');
  }
  if (name === 'inf_mort_world_year_reference' && Object.hasOwn(data, 'inf_mort_world_year')) {
    const period = year(data.inf_mort_world_year);
    return paragraphs(numeric(data.inf_mort_world) && period ? period + ' г.' : '');
  }
  if (/^(?:h_life_benhcmark_world|(?:h_life|inf_mort)_world_(?:year_)?reference|inf_mort_5_benchmark_(?:value|year)|(?:education|health)_world_legend)$/.test(name)) {
    return element.text?.paragraphs;
  }
  if (newEducationHealth) {
    const yearKey = {
      h_spend_sh_gdp_caption: 'h_spend_year',
      out_pocket_exp_caption: 'out_pocket_exp_year',
      basic_sanit_caption: 'basic_sanit_year',
      inf_mort_caption: 'inf_mort_year',
      h_life_exp_caption: 'h_life_exp_year',
      inf_mort_5_caption: 'inf_mort_5_year',
    }[name];
    if (yearKey) {
      const dataKey = name.replace(/_caption$/, /^(?:h_life_exp|inf_mort_5)_/.test(name) ? '_value' : '');
      const actualYear = numeric(data[dataKey]) ? year(data[yearKey]) : '';
      return element.text.paragraphs.map(paragraph => (paragraph.runs || []).map((run, index) => {
        const text = (run.t || '').replace(/,\s*(?:19|20)\d{2}\s*г\.\s*$/u, actualYear ? ', ' + actualYear + ' г.' : '');
        return !forPowerPoint && index > 0 ? '\n' + text : text;
      }));
    }
  }
  if (name === 'inf_mort_5_caption') {
    return byName(source, name) ?? paragraphs('Смертность до 5 лет (на 1 000 живорождений)');
  }
  const gdpSlot = name.match(/^(gdp_n|gdp_ppp|gdp_pc_ppp)(_unit|_rank|_rank_caption|_secondary)?$/u);
  if (gdpSlot) {
    const [, metric, role] = gdpSlot;
    if (role === '_rank' || role === '_rank_caption') {
      const rank = data[metric + '_world_rank'];
      if (!Number.isInteger(rank) || rank < 1) return paragraphs('');
      return role === '_rank' ? paragraphs(rank) : element.text.paragraphs;
    }
    const { value, unit } = gdpNumberAndUnit(source, data, metric);
    if (role === '_unit') return paragraphs(unit);
    return element.gdpCard ? paragraphs(value) : withUnit(element, value, ' ' + unit);
  }
  if (name === 'gdp_n_caption') return paragraphs(`Номинальный ВВП${nominalYear ? `, ${nominalYear} г.` : ''}`);
  if (name === 'gdp_ppp_caption') {
    const actualYear = year(data.gdp_ppp_year ?? byName(source, 'gdp_ppp_year')) || nominalYear;
    return paragraphs(`ВВП по ППС${actualYear ? `, ${actualYear} г.` : ''}`);
  }
  if (name === 'gdp_pc_ppp_caption' || name === 'gdp_pc_ppp_secondary_caption') {
    const actualYear = year(data.gdp_pc_ppp_year) || nominalYear;
    return paragraphs(`ВВП по ППС на душу населения${actualYear ? `, ${actualYear} г.` : ''}`);
  }
  if (name === 'gdp_growth') {
    const growth = percent(chartValue(chart, imf, gdpYear), true);
    return paragraphs(growth ? `${growth} г./г.` : '');
  }
  if (name === 'gdp_growth_caption') {
    const actualYear = numeric(chartValue(chart, imf, gdpYear)) ? gdpYear : '';
    return paragraphs(`Реальный рост ВВП${actualYear ? `, ${actualYear} г.` : ''}`);
  }
  if (name === 'gdp_cagr') return paragraphs(percent(data.CAGR, true));
  if (name === 'gdp_cagr_caption') {
    if (element.text.paragraphs.length > 1) {
      return numeric(data.CAGR)
        ? [forPowerPoint ? null : element.text.paragraphs[0], ['в стране']] : [[''], ['']];
    }
    return paragraphs(numeric(data.CAGR) ? 'среднегодовой рост в 2021–2025 гг.' : 'среднегодовой рост');
  }
  const worldCagr = data.CAGR_w ?? data.cagr_w;
  if (name === 'gdp_cagr_w') return paragraphs(percent(worldCagr, true));
  if (name === 'gdp_cagr_w_caption') {
    const caption = element.text.paragraphs;
    if (!numeric(worldCagr)) return caption.map(() => ['']);
    return forPowerPoint ? caption.map(() => null) : caption;
  }
  const forecastSlot = name.match(/^gdp_forecast_(2026|2027)(_caption)?$/u);
  if (forecastSlot) {
    const series = forecast(chart, data);
    const value = chartValue(chart, series, forecastSlot[1]);
    if (!forecastSlot[2]) return paragraphs(percent(value, true));
    const provider = providerText(series, data).split(',')[0];
    return paragraphs(numeric(value) ? `${provider ? `${provider}, ` : ''}${forecastSlot[1]} г.` : 'прогноз');
  }
  if (name === 'gdp_chart_caption') {
    const years = (chart?.categories || []).map(Number).filter((value) => Number.isInteger(value) && value >= 1900 && value <= 2099);
    return paragraphs(`Реальный рост, %${years.length ? `, ${Math.min(...years)}–${Math.max(...years)} гг.` : ''}`);
  }
  const metric = name.endsWith('_caption') ? name.slice(0, -8) : '';
  if (metricCaptions[metric]) {
    const [label, yearKey, positive] = metricCaptions[metric];
    const value = data[metric];
    const actualYear = numeric(value) && (positive ? value > 0 : value >= 0) ? year(data[yearKey]) : '';
    return paragraphs(`${label}${actualYear ? `, ${actualYear} г.` : ''}`);
  }
  if (staticCaptions[name]) return paragraphs(staticCaptions[name]);
  if (name === 'debt_caption') {
    const supplied = byName(source, name);
    if (supplied !== undefined && flat(supplied).trim()) return supplied;
    return paragraphs('Внешний долг, % ВВП');
  }
  if (name.endsWith('_caption') && !name.startsWith('draft_')) {
    const supplied = byName(source, name);
    if (supplied !== undefined && flat(supplied).trim() && !/Ган[аы]|Африк/iu.test(flat(supplied))) return supplied;
    let label = withoutAuthoredYear(sampleText(element) || flat(currentValue));
    label = label.replace(/,?\s*мир\s+[\d.,]+\s*Мбит\/с/giu, '')
      .replace(/,?\s*Ган[аы](?:\s*\/\s*Африк[а-я\s]*)?/giu, '')
      .replace(/\s*\/\s*Африк[а-я\s]*/giu, '').trim();
    if (/Африк|Ган[аы]/iu.test(label)) return paragraphs('');
    const actualYear = year(data[`${metric}_year`]);
    return paragraphs(`${label}${actualYear ? `, ${actualYear} г.` : ''}`);
  }
  return undefined;
};
