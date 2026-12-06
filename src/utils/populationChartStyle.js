const INTEGER = '#,##0';

// Активные шаблоны хранят население в тысячах, возраст – в годах.
export const populationChartStyle = (element, chart) => {
  if (element?.name !== 'pop_chart' || !chart) return chart;
  const groups = (chart.series || []).filter((series) => series.kind !== 'line' && series.axis !== 'secondary').slice(0, 3);
  const totals = groups.length === 3 ? (chart.categories || []).map((_, index) => {
    const values = groups.map((series) => series.values?.[index]);
    return values.every(Number.isFinite) ? values.reduce((sum, value) => sum + value, 0) : null;
  }).filter(Number.isFinite) : [];
  const rawThousands = element.chart?.axis?.valDispUnit === 1000 || element.chart?.axis?.valMax > 100;
  const thousands = rawThousands && totals.length > 0 && Math.max(...totals) < 10000;
  const displayUnit = rawThousands && !thousands ? 1000 : 1;
  return {
    ...chart,
    labelNumFmt: INTEGER,
    nativeLabelNumFmt: INTEGER,
    valNumFmt: INTEGER,
    secondaryValNumFmt: INTEGER,
    valDispUnit: displayUnit,
    ...(Number.isFinite(chart.valUnit) ? { valUnit: Math.max(displayUnit, Math.ceil(chart.valUnit / displayUnit) * displayUnit) } : {}),
    populationUnit: thousands ? 'тыс. человек' : 'млн человек',
    valAuto: true,
  };
};
