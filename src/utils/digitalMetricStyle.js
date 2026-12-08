import arialMetrics from './arialMetrics.json';

const fromDigitalSource = (data, metric) => ['dig', 'Sheet1'].includes(data?.[`${metric}_source_sheet`]);

export const isDigitalBenchmark = (name, data) => name === 'price_mob_internet_benchmark'
  ? fromDigitalSource(data, 'price_mob_internet')
  : /^benchmark_made_rec_paym(?:_|$)/.test(name) && fromDigitalSource(data, 'benchmark_made_rec_paym');

const styledLine = (line, t) => ({ ...line, runs: [{ ...line.runs[0], t }] });

const datedCaption = (label, year) => year ? label + ', ' + year + ' г.' : label;

export const digitalMetricValue = (element, replacement, data) => {
  const name = element?.semanticName || element?.name || '';
  const lines = element.text?.paragraphs || [];
  const runs = lines[0]?.runs || [];
  if (!runs.length) return null;
  const authored = runs.map(run => run.t).join('');
  const text = Array.isArray(replacement) ? replacement.flat().map(run => typeof run === 'object' ? run.t || '' : run).join('') : String(replacement ?? '');
  if (name === 'datacenters_rank' && fromDigitalSource(data, 'datacenters')) {
    if (lines.length > 1) return [styledLine(lines[0], text), ...lines.slice(1)];
    if (/^\d+$/u.test(authored) && Number.isInteger(data.datacenters_rank)) {
      return [styledLine(lines[0], String(data.datacenters_rank))];
    }
  }
  if (name === 'datacenters_caption' && fromDigitalSource(data, 'datacenters') && authored === 'ЦОДов' && lines.length > 1) {
    const count = data.datacenters_us_count;
    const caption = styledLine(lines[0], datedCaption(authored, data.datacenters_year));
    return Number.isFinite(count)
      ? [caption, styledLine(lines[1], '(1-е место у США – ' + count.toLocaleString('ru-RU') + ')')]
      : [caption];
  }
  if (name === 'ind_internet_caption' && fromDigitalSource(data, 'ind_internet') && authored.startsWith('Пользователи интернета,')) {
    return [styledLine(lines[0], datedCaption('Пользователи интернета, % населения', data.ind_internet_year))];
  }
  if (name === 'median_speed_fixed_internet_ookla_caption'
    && data.median_speed_fixed_internet_ookla_source_sheet === 'Sheet1') {
    return [styledLine(lines[0], datedCaption(authored, data.median_speed_fixed_internet_ookla_year))];
  }
  if (name === 'made_rec_paym_caption' && fromDigitalSource(data, 'made_rec_paym')) {
    const label = authored.replace(/,\s*(?:19|20)\d{2}\s*г\.\s*$/u, '');
    const year = Number.isFinite(data.made_rec_paym) ? data.made_rec_paym_year : null;
    return [styledLine(lines[0], datedCaption(label, year)), ...lines.slice(1)];
  }
  if (name === 'benchmark_made_rec_paym_value' && fromDigitalSource(data, 'benchmark_made_rec_paym') && lines.length > 1) {
    return [styledLine(lines[0], text), ...lines.slice(1)];
  }
  if (name === 'price_mob_internet_caption' && fromDigitalSource(data, 'price_mob_internet')
    && (element.groupPath?.includes('price_mob') || authored.startsWith('Стоимость мобильных данных,'))) {
    const year = data.price_mob_internet_year;
    if (!Number.isInteger(year)) return lines;
    return lines.map(line => ({ ...line, runs: line.runs.map(run => ({
      ...run, t: run.t.replace(/\b(?:19|20)\d{2}(?=\s*г\.)/u, String(year)),
    })) }));
  }
  if (name === 'datacenters_rank_caption' && fromDigitalSource(data, 'datacenters')) {
    return Number.isFinite(data.datacenters_rank) ? lines : [styledLine(lines[0], '')];
  }
  if (name === 'digit_source' && fromDigitalSource(data, 'digital_metrics') && lines.length === 1
    && runs.some(run => run.t === 'World Bank')) {
    return [{ ...lines[0], runs: runs.map(run => run.t === 'World Bank'
      ? { ...run, href: data.ind_internet_source_url || run.href } : run) }];
  }
  if (!['price_mob_internet', 'median_speed_fixed_internet_ookla'].includes(name) || !fromDigitalSource(data, name)) return null;
  if (runs.length < 2 || !/долл|Мбит/u.test(runs.slice(1).map(run => run.t).join(''))) return null;
  return [[{ ...runs[0], t: text }, ...runs.slice(1)]];
};

export const digitalMetricStyle = (element, data) => {
  const name = element?.semanticName || element?.name || '';
  const metric = ['ind_internet', 'datacenters', 'median_speed_fixed_internet_ookla', 'price_mob_internet', 'made_rec_paym', 'benchmark_made_rec_paym']
    .find(key => (name === key || name.startsWith(`${key}_`)) && fromDigitalSource(data, key));
  const authoredSource = name === 'digit_source' && fromDigitalSource(data, 'digital_metrics')
    && element.text?.paragraphs?.length === 1;
  if ((!metric && !authoredSource) || !element?.text || !element.box) return null;
  const width = name === 'datacenters' ? 90
    : name === 'median_speed_fixed_internet_ookla' ? (element.box[2] > 80 ? 115 : 48) : element.box[2];
  const height = name === 'median_speed_fixed_internet_ookla_caption' && data.median_speed_fixed_internet_ookla_year
    ? Math.max(44, element.box[3]) : element.box[3];
  return {
    style: { pad: element.text.pad || [0, 0, 0, 0], wrap: element.text.wrap !== false,
      anchor: element.text.anchor || 'flex-start', preserveSize: true },
    ...(width > element.box[2] || height > element.box[3] ? { box: [element.box[0], element.box[1], width, height] } : {}),
  };
};

const firstLineWidth = (element, value) => {
  const line = value?.[0];
  const runs = Array.isArray(line) ? line : line?.runs || [];
  const defaults = element.text?.paragraphs?.[0]?.runs || [];
  return runs.reduce((total, run, index) => {
    const style = defaults[index] || defaults[0];
    const size = run?.sz ?? style?.sz ?? 0;
    const widths = (run?.b ?? style?.b) ? arialMetrics.bold : arialMetrics.regular;
    return total + Array.from(String(run?.t ?? run ?? ''))
      .reduce((width, char) => width + (widths[char] ?? arialMetrics.fallback) * size, 0);
  }, 0);
};

export const datacenterRankPositions = (elements, text, boxes) => {
  const [count, rank, caption] = ['datacenters', 'datacenters_rank', 'datacenters_rank_caption']
    .map(name => elements.find(element => element.name === name));
  if (!count || !rank || !caption || !text[caption.id]) return {};
  const width = firstLineWidth(rank, text[rank.id]);
  if (!width) return {};

  const box = element => boxes[element.id] || element.box;
  const pad = element => element.text?.pad?.[0] || 0;
  const countRight = box(count)[0] + pad(count) + firstLineWidth(count, text[count.id]);
  const captionLeft = box(caption)[0] + pad(caption);
  const minimum = countRight + 3 - pad(rank);
  const captionGap = 5;
  const maximum = captionLeft - captionGap - width - pad(rank);
  if (minimum > maximum) return {};
  const [x, y, originalWidth, height] = box(rank);
  const left = Math.max(minimum, Math.min(maximum, x));
  const rightPad = rank.text?.pad?.[2] || 0;
  const expandedWidth = Math.max(originalWidth, width + pad(rank) + rightPad + 1);
  const [captionX, ...captionSize] = box(caption);
  const adjacentX = left + pad(rank) + width + captionGap - pad(caption);
  return {
    ...(left !== x || expandedWidth !== originalWidth ? { [rank.id]: [left, y, expandedWidth, height] } : {}),
    ...(adjacentX !== captionX ? { [caption.id]: [adjacentX, ...captionSize] } : {}),
  };
};
