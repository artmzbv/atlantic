import { authoredLegendStyle } from './authoredLegendStyle';
import { legendPlan } from './slideFit';
import { arialTextWidth } from './templateTextFit';

// Вызывается только для диаграмм шаблона 3 после привязки данных.
export const template3ChartStyle = (element, chart, { keepTemplateFonts = false } = {}) => {
  if (!chart || !element?.chart) return chart;
  const name = element.name || '';
  if (name === 'gdp_structure_treemap' && element.chart.kind === 'treemap') {
    return { ...chart, authoredEconomy: true };
  }
  if (keepTemplateFonts && name === 'agro_chart') {
    const groups = Object.values(element.chart.categoriesOuter || {});
    // Имена культур в PowerPoint закрывают номера пар. Числовой внешний
    // уровень нужен, чтобы PowerPoint отрисовал внутренние подписи оси.
    if (groups.length && chart.categories?.length === groups.length * 2) {
      return { ...chart, categoriesOuter: groups, keepNumberedGroups: true };
    }
  }
  if (!keepTemplateFonts && name === 'imp_ru_chart' && element.chart.plot) {
    const plot = chart.plot || element.chart.plot;
    // Leave room for the horizontal tick labels inside the preview SVG.
    const bottom = 18 / element.box[3];
    return { ...chart, plot: { ...plot, h: Math.min(plot.h, 1 - plot.y - bottom) } };
  }
  if (!element.chart.legend) return chart;
  if (keepTemplateFonts && name === 'inbound_arrivals_chart' && element.chart.legend.box) {
    return { ...chart, legendBox: { ...element.chart.legend.box } };
  }
  if (name === 'pop_chart') {
    return authoredLegendStyle(element, chart);
  }
  const trade = /^(?:import|export)_chart$/.test(name);
  if (name === 'generation_chart' || (trade && element.chart.legend.box)) {
    const styled = authoredLegendStyle(element, chart);
    if (keepTemplateFonts || !styled.legendBox) return styled;
    const names = (styled.series || []).map(series => String(series.name || '').trim()).filter(Boolean);
    const plan = legendPlan(names, styled.legendSize, styled.legendBox.w * element.box[2], {
      measureLine: arialTextWidth,
      gridPadding: 8,
    });
    if (!plan || (trade && plan.mode !== 'row')) return styled;
    return { ...styled, legendPpt: trade ? plan : { ...plan, distributeRows: true } };
  }
  return chart;
};
