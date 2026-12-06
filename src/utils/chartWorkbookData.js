const columnName = number => {
  let value = number;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
};

// Явно пустое имя скрытого мирового ряда остаётся пустым и во встроенной книге.
export const seriesNameForWorkbook = (series, index) => series?.name === undefined
  ? `Ряд ${index + 1}` : String(series.name ?? '');

const pairedCategories = categories => categories.length > 0 && categories.length % 2 === 0
  && categories[0] !== categories[1]
  && categories.every((value, index) => value === categories[index % 2]);

const outerLabels = (categories, supplied, keepNumberedGroups) => {
  const paired = pairedCategories(categories);
  let labels = Array.isArray(supplied) ? [...supplied] : null;
  if (labels && paired && labels.length === categories.length / 2) labels = labels.flatMap(value => [value, value]);
  if (labels && labels.length !== categories.length) throw new Error('Число внешних категорий не совпадает с числом строк');
  if (!labels) {
    if (!paired) throw new Error('Для многоуровневой оси нужны внешние категории');
    labels = categories.map((_, index) => Math.floor(index / 2) + 1);
  }
  // Разные невидимые метки сохраняют границы пар после пересчёта Excel.
  // Одинаковая NBSP во всех группах слила бы их в одну категорию.
  const invisible = labels.every(value => /^\s*$|^\d+$/u.test(String(value ?? '')));
  if (keepNumberedGroups || !invisible) return labels.map(value => String(value ?? ''));
  let group = 0;
  let previous;
  return labels.map((value, index) => {
    const key = String(value ?? '');
    if (index === 0 || key !== previous || (paired && index % 2 === 0)) group += 1;
    previous = key;
    return '\u00a0'.repeat(group);
  });
};

// Для обычной оси: A=категория, B..=ряды. Для двухуровневой: A=группа,
// B=категория, C..=ряды. Нули, отрицательные значения и пропуски не меняются.
export const chartWorkbookData = (data, { multiLevel = false, outerCategories } = {}) => {
  if (Array.isArray(data?.nodes)) return null;
  const categories = [...(data?.categories || [])];
  const series = data?.series || [];
  const outer = multiLevel
    ? outerLabels(categories, outerCategories ?? data?.categoriesOuter, data?.keepNumberedGroups)
    : null;
  const categoryColumns = multiLevel ? 2 : 1;
  const lastRow = Math.max(categories.length + 1, 2);
  const headerNames = series.map(seriesNameForWorkbook);
  const categoryHeaders = multiLevel ? ['Группа', 'Категория'] : ['Категория'];
  const headers = [...categoryHeaders, ...headerNames];
  const rows = categories.map((category, index) => [
    ...(multiLevel ? [outer[index]] : []),
    String(category ?? ''),
    ...series.map(item => {
      const value = item.values?.[index];
      return value === null || value === undefined || Number.isNaN(value) ? null : value;
    }),
  ]);
  const categoryFormula = `'data'!$A$2:$${columnName(categoryColumns)}$${lastRow}`;
  return {
    headers, rows, categoryColumns, categoryFormula,
    categoryLevels: multiLevel ? [categories.map(value => String(value ?? '')), outer] : [categories],
    dimension: `A1:${columnName(Math.max(headers.length, 1))}${Math.max(categories.length + 1, 1)}`,
    series: series.map((item, index) => {
      const column = columnName(index + categoryColumns + 1);
      return { name: headerNames[index], column, nameFormula: `'data'!$${column}$1`, valuesFormula: `'data'!$${column}$2:$${column}$${lastRow}` };
    }),
  };
};

export const categoryLevelPoints = values => values.reduce((points, value, index) => {
  if (index === 0 || value !== values[index - 1]) points.push({ index, value });
  return points;
}, []);
