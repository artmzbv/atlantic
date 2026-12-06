export const GROWTH_LABEL_CENTER_GAP = 12;

export const growthPointLabels = (comparison, categories, template) => comparison.map((series, row) => {
  const authored = template.series[row]?.labels;
  const labelledCategories = new Set(Object.entries(authored?.points || {})
    .filter(([, point]) => point.showVal && !point.delete)
    .map(([index]) => String(template.categories[index])));
  const opposingValues = comparison[1 - row].values;
  const points = {};
  series.values.forEach((value, index) => {
    if (!Number.isFinite(value) || !labelledCategories.has(String(categories[index]))) return;
    const opposite = opposingValues[index];
    // В каждом подписанном году нижняя линия получает Below, верхняя – Above.
    // При совпадении или отсутствии второй точки сохраняем обычную сторону ряда.
    const above = Number.isFinite(opposite) && value !== opposite ? value > opposite : row === 0;
    points[index] = { showVal: true, position: above ? 't' : 'b' };
  });
  return { ...series, labels: { ...series.labels, points } };
});
