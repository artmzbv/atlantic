export const populationTrendTitle = (chart) => {
  const neutral = 'Численность и возрастная структура';
  const categories = (chart?.categories || []).map(String);
  const currentIndex = categories.indexOf('2025');
  const projectedIndex = categories.indexOf('2050');
  const groups = (chart?.series || []).filter((series) => series.axis !== 'secondary' && series.kind !== 'line').slice(0, 3);
  if (currentIndex < 0 || projectedIndex < 0 || groups.length !== 3) return neutral;
  const total = (index) => {
    const values = groups.map((series) => series.values?.[index]);
    return values.every((value) => Number.isFinite(value) && value >= 0)
      ? values.reduce((sum, value) => sum + value, 0) : null;
  };
  const current = total(currentIndex);
  const projected = total(projectedIndex);
  if (current === null || projected === null) return neutral;
  const difference = projected - current;
  if (Math.abs(difference) <= Math.max(1, current, projected) * 1e-10) return neutral;
  return difference > 0 ? 'Население будет расти' : 'Население будет падать';
};
