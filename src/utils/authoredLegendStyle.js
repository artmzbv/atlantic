import { LEGEND_MARKER, legendLayout, textWidth } from './sheetChart';

const AUTHORED_LEGENDS = new Set([
  'generation_chart', 'food_chart', 'import_chart', 'export_chart',
  'pop_chart', 'ethnic_groups_chart',
]);

const conciseName = (name, kind) => (kind === 'generation_chart' ? {
  'Нефтепродукты и прочее ископаемое топливо': 'Нефтепродукты',
  Ветроэнергетика: 'Ветер', Биоэнергетика: 'Биоэнергия',
  'Солнечная энергетика': 'Солнце', Гидроэнергетика: 'Гидро',
  'Атомная энергетика': 'АЭС', 'Прочие возобновляемые источники': 'Прочие ВИЭ',
} : kind === 'food_chart' ? {
  'Молоко и молочные продукты': 'Молоко/прод.',
  'Другие подсластители': 'Пр. подсласт.',
  'Пальмоядровое масло': 'Пальмоядр. м.',
} : {})[name] || name;

const legendNames = (element, chart) => (/^(?:pie|doughnut)$/.test(element.chart.kind)
  ? chart.categories || [] : (chart.series || []).map(series => series.name))
  .filter(name => String(name || '').trim());

const wrappedLines = (name, room, font) => {
  let lines = 1;
  let used = 0;
  for (const word of String(name).split(/\s+/).filter(Boolean)) {
    const wordWidth = textWidth(word, font);
    const gap = used ? textWidth(' ', font) : 0;
    if (used && used + gap + wordWidth > room) { lines += 1; used = 0; }
    if (wordWidth > room) {
      const pieces = Math.ceil(wordWidth / Math.max(room, 1));
      lines += pieces - 1;
      used = wordWidth - (pieces - 1) * room;
    } else used += (used ? gap : 0) + wordWidth;
  }
  return lines;
};

const fits = (names, box, font, width, height, name) => {
  if (['food_chart', 'pop_chart', 'ethnic_groups_chart'].includes(name)) {
    const room = Math.max(1, box.w * width * .98 - LEGEND_MARKER * font - 4);
    // PowerPoint gives every entry the height of the tallest wrapped entry.
    // Counting only the sum of wrapped lines clips the final food items.
    const lines = Math.max(1, ...names.map(label => wrappedLines(label, room, font)));
    return names.length * lines * font * 1.28 <= box.h * height * .98;
  }
  const widths = names.map(name => textWidth(String(name), font) + LEGEND_MARKER * font + 4);
  return legendLayout(widths, { w: box.w * width, h: box.h * height }, font, false, names).fontSize >= font;
};

const availableBox = (name, box, h) => name === 'food_chart'
  ? { ...box, y: box.y + (box.h - h) / 2, h }
  : { ...box, h };

const fitAuthoredLegend = (element, chart, name, legend) => {
  const [,, width, height] = element.box || [];
  const font = legend.font?.sz;
  const box = legend.box;
  if (!width || !height || !font || !box) return chart;
  let result = chart;
  let names = legendNames(element, result);
  if (fits(names, box, font, width, height, name)) return result;
  if (name === 'food_chart' || name === 'generation_chart') {
    result = { ...result, series: result.series.map(series => {
      const label = conciseName(series.name, name);
      return label === series.name ? series : { ...series, name: label, sourceName: series.sourceName || series.name };
    }) };
    names = legendNames(element, result);
    if (fits(names, box, font, width, height, name)) return result;
  }
  // Keep the authored font and horizontal alignment. Increase height only as
  // much as the actual entries need; food stays centered on the authored box.
  const center = box.y + box.h / 2;
  const maxHeight = Math.max(box.h, name === 'food_chart' ? 2 * Math.min(center, 1 - center) : 1 - box.y);
  let fittedBox = box;
  if (!fits(names, availableBox(name, box, maxHeight), font, width, height, name)) {
    const widest = Math.max(0, ...names.map(label => textWidth(String(label), font)));
    let narrow = box.w;
    let wide = Math.max(box.w, (widest + LEGEND_MARKER * font + 4) / (width * .98));
    const widthBox = w => ({ ...box, w, x: name === 'food_chart' ? box.x + (box.w - w) / 2 : box.x });
    for (let step = 0; step < 18; step += 1) {
      const middle = (narrow + wide) / 2;
      if (fits(names, availableBox(name, widthBox(middle), maxHeight), font, width, height, name)) wide = middle;
      else narrow = middle;
    }
    fittedBox = widthBox(wide);
  }
  let low = box.h;
  let high = maxHeight;
  if (fits(names, availableBox(name, fittedBox, high), font, width, height, name)) {
    for (let step = 0; step < 18; step += 1) {
      const middle = (low + high) / 2;
      if (fits(names, availableBox(name, fittedBox, middle), font, width, height, name)) high = middle;
      else low = middle;
    }
  }
  return { ...result, legendBox: availableBox(name, fittedBox, high),
    authoredLegendBoxAdjusted: high > box.h + .000001 || fittedBox.w > box.w + .000001 };
};

// The template owns the legend frame and typography; country data owns its entries.
export const authoredLegendStyle = (element, chart) => {
  const name = element?.semanticName || element?.name || '';
  const legend = element?.chart?.legend;
  if (!chart || !legend || !AUTHORED_LEGENDS.has(name)) return chart;
  const styled = {
    ...chart,
    legendBox: legend.box ? { ...legend.box } : undefined,
    legendSize: legend.font?.sz,
    nativeLegendPos: legend.pos,
    nativeLegendItems: undefined,
    preserveAuthoredLegend: true,
    authoredLegendBoxAdjusted: false,
  };
  return fitAuthoredLegend(element, styled, name, legend);
};
