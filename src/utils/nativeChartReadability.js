import { authoredLegendStyle } from './authoredLegendStyle';

// Keep native, editable legends in the authored frame instead of replacing
// them with separate text/icon shapes or expanding their boxes.
export const nativeChartReadability = (element, chart, options = {}) => {
  if (options.templateId === 'template_2') return legacyChartReadability(element, chart, options);
  const result = authoredLegendStyle(element, chart);
  if (!result?.preserveAuthoredLegend) return result;
  const name = element.semanticName || element.name || '';
  if (name === 'generation_chart') {
    return {
      ...result,
      nativeSegmentLabelPadding: 2,
      ...(options.templateId === 'template_3' ? { segmentLabelPadding: 6 } : {}),
    };
  }
  return result;
};

// Только раскладка нативных легенд; исходные ряды и встроенная книга сохраняются.
const foodLines = (name) => ({
  'Молоко и молочные продукты': ['Молоко/прод.'],
  'Другие подсластители': ['Пр. подсласт.'],
  'Пальмоядровое масло': ['Пальмоядр. м.'],
}[name] || [name]);

const legacyChartReadability = (element, chart, { foodLegendRight } = {}) => {
  if (!chart || !element?.chart?.legend || !chart.series?.length) return chart;
  const name = element.semanticName || element.name || '';
  const source = element.chart.legend;
  const box = chart.legendBox || source.box;
  if (!box || !element.box?.[3]) return chart;
  const font = { ...source.font, sz: chart.legendSize || source.font?.sz || 6.19 };
  if (name === 'generation_chart') {
    const items = chart.series.filter(item => String(item.name || '').trim())
      .map(item => ({ name: item.name, color: item.color }));
    const maxRows = Math.max(1, Math.floor(element.box[3] * box.h / font.sz));
    const columns = Math.max(1, Math.min(3, Math.ceil(items.length / maxRows)));
    const columnWidths = columns === 3 ? [.40, .30, .30] : columns === 2 ? [.58, .42] : [1];
    return { ...chart, nativeSegmentLabelPadding: 2,
      nativeLegendItems: { box: { ...box }, font, columns, columnWidths, items } };
  }
  if (name === 'food_chart') {
    const [left, , width] = element.box;
    const reflow = Number.isFinite(foodLegendRight) && width > 0;
    const legendWidth = reflow ? Math.max(box.w, (foodLegendRight - left) / width - box.x) : box.w;
    const items = [...chart.series].reverse().filter(item => String(item.name || '').trim()).map(item => ({
      name: item.name,
      lines: reflow && /^(?:Пальмовое|Подсолнечное) масло$/u.test(item.name) ? item.name.split(' ') : foodLines(item.name),
      color: item.color,
    }));
    return { ...chart, nativeLegendItems: {
      box: { ...box, w: legendWidth }, font, columns: 1, columnWidths: [1], items,
    } };
  }
  return chart;
};
